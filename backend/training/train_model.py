"""Train CodeMind's Random Forest using locally downloaded Hugging Face JSONL files.

Place train.jsonl, validation.jsonl and test.jsonl in training/data/.
Run from backend/: python training/train_model.py
"""
from pathlib import Path
import json
import ast
import pandas as pd
import joblib
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import classification_report, confusion_matrix, roc_auc_score
from sklearn.pipeline import make_pipeline

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = Path(__file__).resolve().parent / "data"
MODEL_PATH = BASE_DIR / "models" / "bug_risk_model.joblib"
REPORT_PATH = BASE_DIR / "models" / "training_report.json"
FEATURES = ["lines", "functions", "classes", "loops", "branches", "calls", "max_nesting", "finding_count"]
SPLITS = ("train", "validation", "test")


def label_to_int(row):
    """Prefer human-readable label_name to avoid assuming numeric label order."""
    name = str(row.get("label_name", "")).strip().lower()
    if name in {"vulnerable", "unsafe", "defective", "buggy", "bug"}:
        return 1
    if name in {"safe", "non-vulnerable", "not vulnerable", "clean", "non-defective"}:
        return 0
    value = row.get("label")
    if value in (0, 1, "0", "1"):
        # Dataset's published labels are binary; this fallback is used only
        # when label_name is missing or unrecognized.
        return int(value)
    raise ValueError(f"Cannot interpret dataset label: label_name={name!r}, label={value!r}")


def extract_features(code):
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError, TypeError):
        return None

    counts = {"functions": 0, "classes": 0, "loops": 0, "branches": 0, "calls": 0}
    max_nesting = 0

    def walk(node, depth=0):
        nonlocal max_nesting
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            counts["functions"] += 1
        elif isinstance(node, ast.ClassDef):
            counts["classes"] += 1
        elif isinstance(node, (ast.For, ast.AsyncFor, ast.While)):
            counts["loops"] += 1
            depth += 1
        elif isinstance(node, (ast.If, ast.IfExp, ast.Try, ast.Match)):
            counts["branches"] += 1
            depth += 1
        elif isinstance(node, ast.Call):
            counts["calls"] += 1
        max_nesting = max(max_nesting, depth)
        for child in ast.iter_child_nodes(node):
            walk(child, depth)

    walk(tree)
    findings = 0
    for node in ast.walk(tree):
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
            findings += 1
        elif isinstance(node, ast.ExceptHandler) and node.type is None:
            findings += 1
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "eval":
            findings += 1
        elif isinstance(node, ast.Compare) and any(isinstance(op, (ast.Eq, ast.NotEq)) for op in node.ops):
            if any(isinstance(v, ast.Constant) and v.value is None for v in node.comparators):
                findings += 1

    lines = code.splitlines()
    findings += sum(len(line) > 120 for line in lines)
    return {
        "lines": len(lines), **counts, "max_nesting": max_nesting,
        "finding_count": findings,
    }


def clean_code(code):
    """Normalize line endings and strip trailing whitespace per line."""
    normalized = code.replace("\r\n", "\n").replace("\r", "\n")
    lines = [line.rstrip() for line in normalized.splitlines()]
    return "\n".join(lines).strip()


def load_split(name):
    path = DATA_DIR / f"{name}.jsonl"
    if not path.exists():
        raise SystemExit(f"Missing {path}. Download {name}.jsonl and place it in backend/training/data/.")
    print(f"Reading {path.name}...")
    frame = pd.read_json(path, lines=True)
    required = {"code", "programming_language"}
    missing = required - set(frame.columns)
    if missing:
        raise SystemExit(f"{path.name} is missing columns: {sorted(missing)}")

    rows = []
    seen = set()
    skipped_language = skipped_invalid = duplicates = 0
    for row in frame.to_dict(orient="records"):
        language = str(row.get("programming_language", "")).strip().lower()
        if language not in {"python", "py"}:
            skipped_language += 1
            continue
        code = row.get("code")
        if not isinstance(code, str) or not code.strip():
            skipped_invalid += 1
            continue
        code = clean_code(code)
        fingerprint = " ".join(code.split())
        if fingerprint in seen:
            duplicates += 1
            continue
        seen.add(fingerprint)
        features = extract_features(code)
        if features is None:
            skipped_invalid += 1
            continue
        try:
            label = label_to_int(row)
        except ValueError as exc:
            raise SystemExit(str(exc))
        rows.append({**features, "has_bug": label})

    result = pd.DataFrame(rows)
    if result.empty or result["has_bug"].nunique() < 2:
        raise SystemExit(f"{name}.jsonl has insufficient usable Python rows/classes: {len(result)}")
    print(f"  Python usable rows: {len(result)} | skipped non-Python: {skipped_language} | invalid: {skipped_invalid} | duplicates: {duplicates}")
    return result


def evaluate(model, frame, split_name):
    x, y = frame[FEATURES], frame["has_bug"].astype(int)
    pred = model.predict(x)
    prob = model.predict_proba(x)[:, 1]
    try:
        auc = float(roc_auc_score(y, prob))
    except ValueError:
        auc = None
    return {
        "split": split_name,
        "rows": int(len(frame)),
        "class_counts": {str(k): int(v) for k, v in y.value_counts().sort_index().items()},
        "roc_auc": auc,
        "classification_report": classification_report(y, pred, output_dict=True, zero_division=0),
        "confusion_matrix": confusion_matrix(y, pred).tolist(),
    }


def main():
    train = load_split("train")
    validation = load_split("validation")
    test = load_split("test")

    model = make_pipeline(
        SimpleImputer(strategy="median"),
        RandomForestClassifier(
            n_estimators=300, random_state=42,
            class_weight="balanced_subsample", min_samples_leaf=2, n_jobs=-1,
        ),
    )
    print("Training Random Forest...")
    model.fit(train[FEATURES], train["has_bug"].astype(int))

    # Validation is reported separately; final test metrics use the held-out test split.
    validation_report = evaluate(model, validation, "validation")
    test_report = evaluate(model, test, "test")

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, MODEL_PATH)
    report = {
        "dataset": "mcanoglu/defect-detection",
        "dataset_page": "https://huggingface.co/datasets/mcanoglu/defect-detection",
        "language_filter": "Python only",
        "label_mapping": "0=safe, 1=vulnerable (label_name is preferred when present)",
        "features": FEATURES,
        "train_rows": int(len(train)),
        "validation": validation_report,
        "test": test_report,
        "caution": "This dataset labels safe/vulnerable code. This model estimates vulnerability-like patterns from structural metrics; it does not prove correctness or detect every logical bug.",
    }
    REPORT_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("\nTraining finished.")
    print(f"Model: {MODEL_PATH}")
    print(f"Report: {REPORT_PATH}")
    print("Test classification report:")
    print(classification_report(test["has_bug"], model.predict(test[FEATURES]), zero_division=0))


if __name__ == "__main__":
    main()
