import ast
import re
from .ml_predictor import predict_risk


def _finding(rule_id, severity, message, node, suggestion, fix=None):
    item = {
        "rule_id": rule_id,
        "severity": severity,
        "message": message,
        "line": getattr(node, "lineno", 1),
        "column": getattr(node, "col_offset", 0),
        "suggestion": suggestion,
    }
    if fix is not None:
        item["fix"] = fix
    return item


def _is_nonzero_numeric_constant(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        return node.value != 0
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
        return _is_nonzero_numeric_constant(node.operand)
    return False


def _is_mutable_default(node):
    if isinstance(node, (ast.List, ast.Dict, ast.Set)):
        return True
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {"list", "dict", "set"}:
        return True
    return False


def _none_comparison_fix(node, lines):
    line_no = getattr(node, "lineno", 1)
    if line_no < 1 or line_no > len(lines):
        return None
    line_text = lines[line_no - 1]
    start_col = getattr(node, "col_offset", 0)
    end_col = getattr(node, "end_col_offset", len(line_text))
    segment = line_text[start_col:end_col]

    for op_str, repl_str in (("== None", "is None"), ("!= None", "is not None")):
        idx = segment.find(op_str)
        if idx != -1:
            return {
                "title": f"Replace with `{repl_str}`",
                "line": line_no,
                "start_col": start_col + idx,
                "end_col": start_col + idx + len(op_str),
                "replacement": repl_str,
            }
    return None


class CodeMetrics(ast.NodeVisitor):
    def __init__(self):
        self.functions = 0
        self.classes = 0
        self.loops = 0
        self.branches = 0
        self.calls = 0
        self.max_nesting = 0
        self._depth = 0

    def visit_FunctionDef(self, node):
        self.functions += 1
        self.generic_visit(node)

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node):
        self.classes += 1
        self.generic_visit(node)

    def visit_For(self, node):
        self.loops += 1
        self._nested(node)

    def visit_AsyncFor(self, node):
        self.loops += 1
        self._nested(node)

    def visit_While(self, node):
        self.loops += 1
        self._nested(node)

    def visit_If(self, node):
        self.branches += 1
        self._nested(node)

    def visit_Try(self, node):
        self.branches += len(node.handlers) + 1
        self._nested(node)

    def visit_Call(self, node):
        self.calls += 1
        self.generic_visit(node)

    def _nested(self, node):
        self._depth += 1
        self.max_nesting = max(self.max_nesting, self._depth)
        for child in ast.iter_child_nodes(node):
            self.visit(child)
        self._depth -= 1


def _build_optimizations(metrics):
    optimizations = []
    if metrics["max_nesting"] >= 4:
        optimizations.append({
            "title": "Reduce deeply nested control flow",
            "detail": "Consider guard clauses or extracting nested logic into small functions.",
            "line": 1,
        })
    if metrics["loops"] >= 3:
        optimizations.append({
            "title": "Review repeated iteration",
            "detail": "Check whether repeated passes can be combined or whether a suitable set/dictionary lookup can avoid nested scans.",
            "line": 1,
        })
    if not optimizations:
        optimizations.append({
            "title": "Benchmark before optimizing",
            "detail": "No obvious structural optimization pattern was identified. Profile representative inputs before changing code.",
            "line": 1,
        })
    return optimizations


def _check_python_call(node, findings):
    func = node.func
    if isinstance(func, ast.Name):
        if func.id == "eval":
            findings.append(_finding(
                "PY-SEC-001", "error",
                "Use of eval can execute dynamically supplied code.",
                node, "Avoid eval; use a safe parser or an explicit mapping of allowed operations.",
            ))
        elif func.id == "exec":
            findings.append(_finding(
                "PY-SEC-002", "error",
                "Use of exec can execute arbitrary Python code.",
                node, "Avoid dynamic code execution with exec; refactor to explicit functions or dispatch tables.",
            ))
    elif isinstance(func, ast.Attribute) and isinstance(func.value, ast.Name):
        mod = func.value.id
        attr = func.attr
        if mod == "pickle" and attr in {"load", "loads"}:
            findings.append(_finding(
                "PY-SEC-003", "error",
                f"pickle.{attr} can execute arbitrary code on untrusted data.",
                node, "Use JSON or another safe data format for untrusted inputs.",
            ))
        elif mod == "os" and attr == "system":
            findings.append(_finding(
                "PY-SEC-004", "error",
                "os.system invokes a shell and is vulnerable to command injection.",
                node, "Use subprocess.run with an argument list and shell=False.",
            ))
        elif mod == "subprocess":
            for kw in node.keywords:
                if kw.arg == "shell" and isinstance(kw.value, ast.Constant) and kw.value.value is True:
                    findings.append(_finding(
                        "PY-SEC-004", "error",
                        f"subprocess.{attr} with shell=True can allow shell injection.",
                        node, "Pass an explicit argument list and set shell=False.",
                    ))
                    break
        elif mod == "yaml" and attr == "load":
            has_loader = any(kw.arg == "Loader" for kw in node.keywords)
            if not has_loader:
                findings.append(_finding(
                    "PY-SEC-005", "warning",
                    "yaml.load without an explicit Loader can be unsafe on untrusted input.",
                    node, "Use yaml.safe_load(...) or pass Loader=yaml.SafeLoader.",
                ))


def _check_unused_imports(tree, findings):
    imported = []
    used_names = set()

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                bound = alias.asname or alias.name.split(".")[0]
                if bound != "*":
                    imported.append((bound, node))
        elif isinstance(node, ast.ImportFrom):
            if node.module == "__future__":
                continue
            for alias in node.names:
                if alias.name == "*":
                    continue
                bound = alias.asname or alias.name
                imported.append((bound, node))
        elif isinstance(node, ast.Name) and isinstance(node.ctx, (ast.Load, ast.Del)):
            used_names.add(node.id)

    for name, node in imported:
        if name not in used_names:
            findings.append(_finding(
                "PY-STYLE-003", "info",
                f"Imported name '{name}' appears to be unused.",
                node, f"Remove the unused import '{name}' if it is not needed.",
            ))


def analyze_python(code: str, filename: str):
    tree = ast.parse(code, filename=filename)
    lines = code.splitlines()
    findings = []
    metrics_visitor = CodeMetrics()
    metrics_visitor.visit(tree)

    for node in ast.walk(tree):
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
            if not _is_nonzero_numeric_constant(node.right):
                findings.append(_finding(
                    "PY-DIV-001", "warning",
                    "Division detected; verify that the denominator cannot be zero.",
                    node, "Validate the denominator or handle the zero case.",
                ))
        elif isinstance(node, ast.ExceptHandler) and node.type is None:
            findings.append(_finding(
                "PY-EXC-001", "warning",
                "Bare except catches nearly every exception, including system-exiting exceptions.",
                node, "Catch the specific exception types you expect.",
            ))
        elif isinstance(node, ast.Call):
            _check_python_call(node, findings)
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            defaults = list(node.args.defaults) + [d for d in node.args.kw_defaults if d is not None]
            for default in defaults:
                if _is_mutable_default(default):
                    findings.append(_finding(
                        "PY-BUG-001", "warning",
                        f"Function '{node.name}' uses a mutable default argument.",
                        default, "Use None as the default and initialize a new object inside the function.",
                    ))
                    break
        elif isinstance(node, ast.Compare):
            if any(isinstance(op, (ast.Eq, ast.NotEq)) for op in node.ops):
                if any(isinstance(v, ast.Constant) and v.value is None for v in node.comparators):
                    findings.append(_finding(
                        "PY-STYLE-001", "info",
                        "Prefer identity comparison when checking against None.",
                        node, "Use `is None` or `is not None`.",
                        fix=_none_comparison_fix(node, lines),
                    ))

    _check_unused_imports(tree, findings)

    long_lines = [i + 1 for i, line in enumerate(lines) if len(line) > 120]
    for line_no in long_lines[:20]:
        findings.append({
            "rule_id": "PY-STYLE-002", "severity": "info",
            "message": "Line is longer than 120 characters.",
            "line": line_no, "column": 120,
            "suggestion": "Consider splitting the expression for readability.",
        })

    metrics = {
        "lines": len(lines),
        "functions": metrics_visitor.functions,
        "classes": metrics_visitor.classes,
        "loops": metrics_visitor.loops,
        "branches": metrics_visitor.branches,
        "calls": metrics_visitor.calls,
        "max_nesting": metrics_visitor.max_nesting,
    }
    prediction = predict_risk(metrics, findings)
    optimizations = _build_optimizations(metrics)

    return {
        "filename": filename,
        "risk_score": prediction["score"],
        "risk_source": prediction["source"],
        "summary": f"{len(findings)} finding(s) detected.",
        "findings": sorted(findings, key=lambda x: (x["line"], x["column"])),
        "metrics": metrics,
        "optimization_suggestions": optimizations,
    }


GENERIC_RULES = {
    "javascript": [
        (r"\beval\s*\(", "JS-SEC-001", "error", "Use of eval() can execute arbitrary JavaScript.", "Avoid eval(); parse data with JSON.parse or explicit logic."),
        (r"\.innerHTML\s*=", "JS-SEC-002", "warning", "Direct assignment to innerHTML can introduce XSS vulnerabilities.", "Prefer textContent or sanitize HTML before inserting."),
        (r"\bdocument\.write\s*\(", "JS-SEC-003", "warning", "document.write() can block rendering and introduce XSS risks.", "Use DOM manipulation methods instead."),
    ],
    "typescript": [
        (r"\beval\s*\(", "TS-SEC-001", "error", "Use of eval() can execute arbitrary code.", "Avoid eval(); parse data safely."),
        (r"\.innerHTML\s*=", "TS-SEC-002", "warning", "Direct assignment to innerHTML can introduce XSS vulnerabilities.", "Prefer textContent or sanitize HTML."),
        (r":\s*any\b", "TS-STYLE-001", "info", "Explicit 'any' type weakens TypeScript type safety.", "Replace 'any' with a specific type or 'unknown'."),
    ],
    "java": [
        (r"Runtime\.getRuntime\(\)\.exec\s*\(", "JAVA-SEC-001", "error", "Runtime.exec() can allow command injection if inputs are unsanitized.", "Use ProcessBuilder with explicit argument arrays."),
        (r"catch\s*\([^)]*\)\s*\{\s*\}", "JAVA-EXC-001", "warning", "Empty catch block silently swallows exceptions.", "Log the exception or handle it explicitly."),
    ],
    "c": [
        (r"\bgets\s*\(", "C-SEC-001", "error", "gets() is unsafe and causes buffer overflows.", "Use fgets() with an explicit buffer size."),
        (r"\b(strcpy|strcat|sprintf)\s*\(", "C-SEC-002", "warning", "Unbounded string function may overflow destination buffers.", "Prefer bounded alternatives like strncpy, strncat, or snprintf."),
        (r"\bsystem\s*\(", "C-SEC-003", "error", "system() invokes a shell and risks command injection.", "Use exec-family functions with validated arguments."),
    ],
    "cpp": [
        (r"\bgets\s*\(", "CPP-SEC-001", "error", "gets() is unsafe and causes buffer overflows.", "Use std::getline or fgets()."),
        (r"\b(strcpy|strcat|sprintf)\s*\(", "CPP-SEC-002", "warning", "Unbounded C string function may overflow buffers.", "Prefer std::string or bounded snprintf/strncpy."),
        (r"\bsystem\s*\(", "CPP-SEC-003", "error", "system() invokes a shell and risks command injection.", "Avoid system() on untrusted input."),
    ],
}


def analyze_generic(code: str, filename: str, language: str):
    """Heuristic structural and pattern-based analysis for JS, TS, Java, C, and C++."""
    lang = language.lower()
    lines = code.splitlines()
    findings = []

    depth = 0
    max_nesting = 0
    functions = 0
    loops = 0
    branches = 0
    calls = 0

    func_re = re.compile(r"\b(function\b|def\b|class\b|=>|(?:public|private|protected|static|void|int|double|float|bool|auto|std::\w+)\s+\w+\s*\()")
    loop_re = re.compile(r"\b(for|while|do)\b")
    branch_re = re.compile(r"\b(if|else\s+if|switch|case|catch)\b")
    call_re = re.compile(r"\b[A-Za-z_]\w*\s*\(")
    rules = GENERIC_RULES.get(lang, [])

    for idx, line in enumerate(lines, start=1):
        stripped = line.strip()
        if not stripped.startswith("//"):
            depth += line.count("{") - line.count("}")
            depth = max(0, depth)
            max_nesting = max(max_nesting, depth)

            if func_re.search(line):
                functions += 1
            loops += len(loop_re.findall(line))
            branches += len(branch_re.findall(line))
            calls += len(call_re.findall(line))

            for pattern, rule_id, severity, message, suggestion in rules:
                match = re.search(pattern, line)
                if match:
                    findings.append({
                        "rule_id": rule_id,
                        "severity": severity,
                        "message": message,
                        "line": idx,
                        "column": match.start(),
                        "suggestion": suggestion,
                    })

        if len(line) > 120:
            findings.append({
                "rule_id": f"{lang.upper()}-STYLE-002",
                "severity": "info",
                "message": "Line is longer than 120 characters.",
                "line": idx,
                "column": 120,
                "suggestion": "Consider splitting the expression for readability.",
            })

    metrics = {
        "lines": len(lines),
        "functions": functions,
        "classes": len(re.findall(r"\bclass\s+\w+", code)),
        "loops": loops,
        "branches": branches,
        "calls": calls,
        "max_nesting": max_nesting,
    }
    prediction = predict_risk(metrics, findings)
    optimizations = _build_optimizations(metrics)

    return {
        "filename": filename,
        "risk_score": prediction["score"],
        "risk_source": prediction["source"],
        "summary": f"{len(findings)} finding(s) detected ({lang}).",
        "findings": sorted(findings, key=lambda x: (x["line"], x["column"])),
        "metrics": metrics,
        "optimization_suggestions": optimizations,
    }
