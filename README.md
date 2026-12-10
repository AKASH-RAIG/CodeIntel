# CodeMind AI

A Python-first intelligent code analysis and optimization tool built as a VS Code extension with a FastAPI backend.

## Features
- Analyze the active Python file from VS Code.
- Detect common bugs and risky patterns using AST-based static analysis.
- Calculate maintainability metrics and a transparent heuristic risk score.
- Optionally use a trained scikit-learn model for defect-risk prediction.
- Suggest safe, reviewable optimization ideas.
- Display findings in VS Code diagnostics and an output panel.
- No code is changed automatically; review suggestions before applying them.

## Architecture
- `vscode-extension/`: TypeScript extension that reads the active editor and displays findings.
- `backend/`: FastAPI service, Python AST analyzer, feature extraction and optional ML model.
- `backend/training/`: Hugging Face download and model-training pipeline.

## Requirements
- Python 3.10+
- Node.js 18+
- VS Code
- npm

## Run the backend
```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
Check `http://127.0.0.1:8000/health`.

## Run the VS Code extension
Open `vscode-extension` in VS Code:
```bash
npm install
npm run compile
```
Press `F5` to launch an Extension Development Host. Open a `.py` file and run:
`CodeMind AI: Analyze Current Python File`

## Train the ML model using downloaded Hugging Face files
Download `train.jsonl`, `validation.jsonl`, and `test.jsonl` from:
https://huggingface.co/datasets/mcanoglu/defect-detection

Place all three files in `backend/training/data/` (the folder contains a
`PUT_DATASET_FILES_HERE.txt` reminder). Then run from `backend/`:

```bash
pip install -r requirements.txt
python training/train_model.py
```

The script filters Python examples, extracts AST-based metrics, trains on the
train split, reports validation metrics, and evaluates once on the held-out
test split. It saves `models/bug_risk_model.joblib` and
`models/training_report.json`.

The dataset labels safe/vulnerable code. This is a vulnerability-like risk
classification task, not a guarantee of detecting every logical bug. Review
all automated findings and fixes before applying them.

## API
`POST /analyze`
```json
{
  "language": "python",
  "filename": "example.py",
  "code": "def f(x):\n    return 10 / x\n"
}
```

## Important limitations
- This is an MVP, not a replacement for a compiler, security scanner, test suite, or human code review.
- Static analysis can produce false positives and cannot prove that code is correct.
- Optimization suggestions are advisory; benchmark before adopting them.
- The optional ML model is only meaningful when trained on representative, correctly labeled data.
- The API binds to localhost by default. Do not expose it publicly without authentication, rate limits and secure deployment controls.
