from functools import lru_cache
from pathlib import Path
import joblib
import pandas as pd

MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "bug_risk_model.joblib"

FEATURE_COLUMNS = [
    "lines",
    "functions",
    "classes",
    "loops",
    "branches",
    "calls",
    "max_nesting",
    "finding_count",
]


@lru_cache(maxsize=1)
def _load_model():
    """Load and cache the trained scikit-learn risk model if present."""
    if not MODEL_PATH.exists():
        return None
    return joblib.load(MODEL_PATH)


def predict_risk(metrics, findings):
    """Predict defect-risk score (0-100) using the cached ML model or heuristic fallback."""
    try:
        model = _load_model()
        if model is not None:
            row = pd.DataFrame([{
                "lines": metrics.get("lines", 0),
                "functions": metrics.get("functions", 0),
                "classes": metrics.get("classes", 0),
                "loops": metrics.get("loops", 0),
                "branches": metrics.get("branches", 0),
                "calls": metrics.get("calls", 0),
                "max_nesting": metrics.get("max_nesting", 0),
                "finding_count": len(findings),
            }], columns=FEATURE_COLUMNS)
            probability = float(model.predict_proba(row)[0][1])
            return {"score": round(probability * 100), "source": "trained_ml_model"}
    except Exception:
        # Fall through safely if the local model is incompatible.
        pass

    # Transparent baseline score; this is NOT a trained ML prediction.
    score = 8
    score += min(metrics.get("branches", 0) * 3, 24)
    score += min(metrics.get("loops", 0) * 4, 20)
    score += min(metrics.get("max_nesting", 0) * 7, 28)
    score += min(len(findings) * 5, 25)
    return {"score": min(score, 99), "source": "heuristic_baseline"}
