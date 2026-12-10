import ast
from pathlib import Path
from .ml_predictor import predict_risk

def _finding(rule_id, severity, message, node, suggestion):
    return {
        "rule_id": rule_id,
        "severity": severity,
        "message": message,
        "line": getattr(node, "lineno", 1),
        "column": getattr(node, "col_offset", 0),
        "suggestion": suggestion,
    }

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

def analyze_python(code: str, filename: str):
    tree = ast.parse(code, filename=filename)
    findings = []
    metrics_visitor = CodeMetrics()
    metrics_visitor.visit(tree)

    for node in ast.walk(tree):
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
            # A conservative syntactic warning: denominator may be zero at runtime.
            findings.append(_finding(
                "PY-DIV-001", "warning",
                "Division detected; verify that the denominator cannot be zero.",
                node, "Validate the denominator or handle the zero case."
            ))
        elif isinstance(node, ast.ExceptHandler) and node.type is None:
            findings.append(_finding(
                "PY-EXC-001", "warning",
                "Bare except catches nearly every exception, including system-exiting exceptions.",
                node, "Catch the specific exception types you expect."
            ))
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "eval":
            findings.append(_finding(
                "PY-SEC-001", "error",
                "Use of eval can execute dynamically supplied code.",
                node, "Avoid eval; use a safe parser or an explicit mapping of allowed operations."
            ))
        elif isinstance(node, ast.Compare):
            if any(isinstance(op, (ast.Eq, ast.NotEq)) for op in node.ops):
                if any(isinstance(v, ast.Constant) and v.value is None for v in node.comparators):
                    findings.append(_finding(
                        "PY-STYLE-001", "info",
                        "Prefer identity comparison when checking against None.",
                        node, "Use `is None` or `is not None`."
                    ))

    lines = code.splitlines()
    long_lines = [i + 1 for i, line in enumerate(lines) if len(line) > 120]
    for line_no in long_lines[:20]:
        findings.append({
            "rule_id": "PY-STYLE-002", "severity": "info",
            "message": "Line is longer than 120 characters.",
            "line": line_no, "column": 120,
            "suggestion": "Consider splitting the expression for readability."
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
    optimizations = []
    if metrics["max_nesting"] >= 4:
        optimizations.append({
            "title": "Reduce deeply nested control flow",
            "detail": "Consider guard clauses or extracting nested logic into small functions.",
            "line": 1
        })
    if metrics["loops"] >= 3:
        optimizations.append({
            "title": "Review repeated iteration",
            "detail": "Check whether repeated passes can be combined or whether a suitable set/dictionary lookup can avoid nested scans.",
            "line": 1
        })
    if not optimizations:
        optimizations.append({
            "title": "Benchmark before optimizing",
            "detail": "No obvious structural optimization pattern was identified. Profile representative inputs before changing code.",
            "line": 1
        })

    return {
        "filename": filename,
        "risk_score": prediction["score"],
        "risk_source": prediction["source"],
        "summary": f"{len(findings)} finding(s) detected.",
        "findings": sorted(findings, key=lambda x: (x["line"], x["column"])),
        "metrics": metrics,
        "optimization_suggestions": optimizations,
    }
