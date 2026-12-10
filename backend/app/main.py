
import json
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .analyzer import analyze_generic, analyze_python


app = FastAPI(title="CodeMind AI API", version="0.1.0")


# Frontend directory
PROJECT_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = PROJECT_ROOT / "backend"
WEB_UI_DIR = PROJECT_ROOT / "web-ui"

WORKSPACE_ENTRIES = [
    {"path": "app/main.py", "name": "main.py", "folder": "CODEMIND AI", "language": "python"},
    {"path": "app/analyzer.py", "name": "analyzer.py", "folder": "CODEMIND AI", "language": "python"},
    {"path": "app/ml_predictor.py", "name": "ml_predictor.py", "folder": "CODEMIND AI", "language": "python"},
    {"path": "training/train_model.py", "name": "train_model.py", "folder": "CODEMIND AI", "language": "python"},
    {"path": "requirements.txt", "name": "requirements.txt", "folder": "CODEMIND AI", "language": "plaintext"},
    {"path": "models/bug_risk_model.joblib", "name": "bug_risk_model.joblib", "folder": "MODELS", "language": "json"},
    {"path": "models/training_report.json", "name": "training_report.json", "folder": "MODELS", "language": "json"},
]
ALLOWED_WORKSPACE_PATHS = {entry["path"]: entry for entry in WORKSPACE_ENTRIES}


# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


# Request model
class AnalyzeRequest(BaseModel):
    language: str = "python"
    filename: str = Field(default="untitled.py", max_length=255)
    code: str = Field(min_length=1, max_length=500_000)


# Backend health check
@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "codemind-ai"
    }


@app.get("/workspace/files")
def list_workspace_files():
    files = []
    for entry in WORKSPACE_ENTRIES:
        target = (BACKEND_DIR / entry["path"]).resolve()
        if target.exists() and target.is_file():
            files.append({
                **entry,
                "size": target.stat().st_size,
            })
    return {"files": files}


@app.get("/workspace/file")
def read_workspace_file(path: str = Query(..., min_length=1, max_length=255)):
    normalized = path.replace("\\", "/").lstrip("/")
    entry = ALLOWED_WORKSPACE_PATHS.get(normalized)
    if not entry:
        raise HTTPException(status_code=404, detail="File not found in workspace.")

    target = (BACKEND_DIR / normalized).resolve()
    if BACKEND_DIR.resolve() not in target.parents or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found.")

    if target.suffix == ".joblib":
        report_path = (BACKEND_DIR / "models" / "training_report.json").resolve()
        report_data = None
        if report_path.is_file():
            try:
                report_data = json.loads(report_path.read_text(encoding="utf-8"))
            except Exception:
                report_data = None
        summary = {
            "file": entry["path"],
            "type": "scikit-learn serialized model (binary .joblib)",
            "size_bytes": target.stat().st_size,
            "note": "Binary joblib weights cannot be edited as plain text. Training metadata is shown below.",
            "training_report": report_data,
        }
        return {
            **entry,
            "binary": True,
            "content": json.dumps(summary, indent=2),
        }

    return {
        **entry,
        "binary": False,
        "content": target.read_text(encoding="utf-8"),
    }


# Code analysis API (Python AST + multi-language heuristics)
LANGUAGE_ALIASES = {
    "python": "python",
    "py": "python",
    "javascript": "javascript",
    "js": "javascript",
    "typescript": "typescript",
    "ts": "typescript",
    "java": "java",
    "c": "c",
    "cpp": "cpp",
    "c++": "cpp",
}


@app.post("/analyze")
def analyze(request: AnalyzeRequest):
    normalized_lang = LANGUAGE_ALIASES.get(request.language.lower())
    if not normalized_lang:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported language '{request.language}'. Supported: python, javascript, typescript, java, c, cpp."
        )

    if normalized_lang != "python":
        return analyze_generic(request.code, request.filename, normalized_lang)

    try:
        return analyze_python(
            request.code,
            request.filename
        )

    except SyntaxError as exc:
        return {
            "filename": request.filename,
            "risk_score": 0,
            "risk_source": "not_scored",
            "summary": "Python syntax error",
            "findings": [
                {
                    "rule_id": "PY-SYNTAX",
                    "severity": "error",
                    "message": exc.msg or "Invalid Python syntax",
                    "line": exc.lineno or 1,
                    "column": max((exc.offset or 1) - 1, 0),
                    "suggestion": "Fix the syntax error, then run analysis again."
                }
            ],
            "metrics": {},
            "optimization_suggestions": []
        }


# Serve the frontend from the same FastAPI server.
# Keep this mount AFTER the API routes.
if WEB_UI_DIR.exists():
    app.mount(
        "/",
        StaticFiles(directory=str(WEB_UI_DIR), html=True),
        name="web-ui"
    )
else:
    print(f"WARNING: Frontend directory not found: {WEB_UI_DIR}")
