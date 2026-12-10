# CodeMind AI

**CodeMind AI** is an intelligent code analysis and optimization
platform featuring a Monaco-based code editor, Python static analysis,
machine-learning-based risk prediction, and a FastAPI backend.

The project combines a VS Code-inspired editing experience with
automated code quality analysis to help developers identify potential
bugs, understand code complexity, and improve maintainability.

## Features

### Code Editor

-   Monaco Editor with a VS Code-inspired interface.
-   Multi-language editing support:
    -   Python
    -   Java
    -   C
    -   C++
    -   JavaScript
    -   TypeScript
-   Syntax highlighting and editor suggestions.
-   Language selection directly from the editor.
-   Code editing with line numbers and minimap.

### Code Analysis

-   AST-based Python static analysis.
-   Detection of potentially risky coding patterns.
-   Identification of common issues, including:
    -   Possible division by zero.
    -   Bare exception handling.
    -   Unsafe use of `eval()`.
    -   Comparisons with `None` using equality operators.
    -   Excessively long lines.
-   Code complexity and maintainability metrics.
-   Optimization suggestions.

### Machine Learning

-   Optional trained scikit-learn model for code risk prediction.
-   Feature extraction using Python AST metrics.
-   Heuristic-based fallback risk scoring.
-   Risk score displayed through the web interface.

### Backend

-   FastAPI-based REST API.
-   Frontend and backend served through a single server.
-   API documentation through Swagger UI.
-   Health-check endpoint.

## Project Architecture

``` text
codemind-ai/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── analyzer.py
│   │   └── ml_predictor.py
│   ├── models/
│   │   └── bug_risk_model.joblib
│   ├── training/
│   │   ├── train_model.py
│   │   ├── train.jsonl
│   │   ├── validation.jsonl
│   │   └── test.jsonl
│   └── requirements.txt
├── vscode-extension/
│   ├── src/
│   ├── package.json
│   └── tsconfig.json
├── web-ui/
│   ├── index.html
│   ├── style.css
│   ├── app.js
│   └── editor.js
├── README.md
└── .gitignore
```

## Technologies Used

  Component           Technology
  ------------------- -----------------------
  Frontend            HTML, CSS, JavaScript
  Code Editor         Monaco Editor
  Backend             Python, FastAPI
  Static Analysis     Python AST
  Machine Learning    Scikit-learn
  Model Storage       Joblib
  VS Code Extension   TypeScript
  API Communication   REST API

## Requirements

-   Python 3.10 or higher.
-   VS Code or another code editor.
-   Existing Python dependencies from `backend/requirements.txt`.
-   Internet connection for loading Monaco Editor from its CDN.

## Installation and Setup

### 1. Clone the repository

``` bash
git clone https://github.com/AKASH-RAIG/CodeIntel.git
cd CodeIntel
```

### 2. Activate the Python environment

If you already have a virtual environment:

**Windows PowerShell**

``` powershell
.\.venv\Scripts\Activate.ps1
```

If setting up a fresh environment:

``` powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

Install backend dependencies if necessary:

``` powershell
pip install -r backend/requirements.txt
```

### 3. Start CodeMind AI

Run this command from the project root:

``` powershell
python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765 --reload
```

The FastAPI server serves both the web interface and backend API.

### 4. Open the application

-   **Web Application:** http://127.0.0.1:8765
-   **API Documentation:** http://127.0.0.1:8765/docs
-   **Backend Health:** http://127.0.0.1:8765/health

Only one server needs to be started. There is no need to launch a
separate frontend development server.

## API Documentation

### Health Check

`GET /health`

Example response:

``` json
{
  "status": "ok",
  "service": "codemind-ai"
}
```

### Analyze Code

`POST /analyze`

Example request:

``` json
{
  "language": "python",
  "filename": "example.py",
  "code": "def divide(a, b):\n    return 10 / b"
}
```

The endpoint returns: - Risk score. - Risk prediction source. - Analysis
summary. - Detected findings. - Code metrics. - Optimization
suggestions.

## Machine Learning Model

CodeMind AI includes an optional trained machine-learning model for code
risk prediction.

The model uses extracted code metrics, including: - Number of lines. -
Number of functions. - Number of classes. - Number of loops. - Number of
branches. - Number of function calls. - Maximum nesting depth. - Number
of detected findings.

The trained model is stored at:

`backend/models/bug_risk_model.joblib`

If the trained model is unavailable or cannot be loaded, the backend
uses a heuristic-based scoring mechanism.

### Training the Model

The training pipeline uses the Hugging Face dataset:

[Defect Detection
Dataset](https://huggingface.co/datasets/mcanoglu/defect-detection)

Download: - `train.jsonl` - `validation.jsonl` - `test.jsonl`

Place the files in the expected training data directory and execute:

``` powershell
cd backend
python training/train_model.py
```

The training pipeline extracts features, trains the classifier,
evaluates its performance, and saves the model and training report.

## Current Language Support

  Language     Editor Support   Backend Analysis
  ------------ ---------------- ------------------
  Python       Yes              Yes
  Java         Yes              Not implemented
  C            Yes              Not implemented
  C++          Yes              Not implemented
  JavaScript   Yes              Not implemented
  TypeScript   Yes              Not implemented

The current trained risk-prediction model is designed around Python code
metrics. Its predictions should not be interpreted as valid risk
predictions for other programming languages.

## VS Code Extension

The project also contains a VS Code extension.

To build the extension:

``` powershell
cd vscode-extension
npm install
npm run compile
```

Open the extension project in VS Code and press `F5` to launch the
Extension Development Host.

The extension provides the command:

`CodeMind AI: Analyze Current Python File`

## Future Enhancements

-   Gemini-powered AI code completion.
-   AI-powered code explanations and suggestions.
-   Multi-language static analysis.
-   Real-time diagnostics.
-   Automated code correction with developer approval.
-   Code execution and output management.
-   Improved editor navigation and file management.
-   Language-specific risk prediction models.

## Limitations

-   Python is currently the only language supported by the backend
    analysis endpoint.
-   Monaco syntax highlighting does not replace compiler diagnostics or
    language servers.
-   Static analysis may produce false positives and cannot guarantee
    code correctness.
-   Machine-learning predictions depend on the quality and
    representativeness of training data.
-   Optimization suggestions are advisory and should be reviewed before
    implementation.
-   The current backend is intended for local development, not
    unrestricted public deployment.

## Security

-   Never commit API keys, credentials, or `.env` files.
-   Keep local virtual environments and `node_modules` out of Git.
-   Do not expose the development backend publicly without appropriate
    authentication and security controls.

## Author

**CodeMind AI**

Developed as a code analysis and optimization project integrating static
analysis, machine learning, and an interactive code editor.

------------------------------------------------------------------------

*CodeMind AI --- Write better code. Detect risks. Improve quality.*
