from pathlib import Path
import joblib

MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "bug_risk_model.joblib"

def predict_risk(metrics, findings):
    if MODEL_PATH.exists():
        try:
            model = joblib.load(MODEL_PATH)
            row = [[
                metrics.get("lines", 0),
                metrics.get("functions", 0),
                metrics.get("classes", 0),
                metrics.get("loops", 0),
                metrics.get("branches", 0),
                metrics.get("calls", 0),
                metrics.get("max_nesting", 0),
                len(findings),
            ]]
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
