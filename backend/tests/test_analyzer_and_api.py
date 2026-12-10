import sys
import unittest
import warnings
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.analyzer import analyze_generic, analyze_python
from app.main import app
from app.ml_predictor import _load_model, predict_risk


class AnalyzerTests(unittest.TestCase):
    def test_division_skips_nonzero_constant_denominator(self):
        res = analyze_python("def half(x):\n    return x / 2\n", "half.py")
        rule_ids = [f["rule_id"] for f in res["findings"]]
        self.assertNotIn("PY-DIV-001", rule_ids)

    def test_division_flags_variable_or_zero_denominator(self):
        res = analyze_python("def div(a, b):\n    return a / b\n", "div.py")
        rule_ids = [f["rule_id"] for f in res["findings"]]
        self.assertIn("PY-DIV-001", rule_ids)

    def test_security_and_bug_rules(self):
        code = (
            "import os\n"
            "import json\n"
            "import pickle\n"
            "import subprocess\n"
            "def bad(items=[]):\n"
            "    if items == None:\n"
            "        eval('1+1')\n"
            "        exec('pass')\n"
            "        pickle.loads(b'')\n"
            "        os.system('ls')\n"
            "        subprocess.run('ls', shell=True)\n"
        )
        res = analyze_python(code, "bad.py")
        rule_ids = {f["rule_id"] for f in res["findings"]}
        self.assertTrue({
            "PY-SEC-001",
            "PY-SEC-002",
            "PY-SEC-003",
            "PY-SEC-004",
            "PY-BUG-001",
            "PY-STYLE-001",
            "PY-STYLE-003",
        }.issubset(rule_ids))

        style_finding = next(f for f in res["findings"] if f["rule_id"] == "PY-STYLE-001")
        self.assertIn("fix", style_finding)
        self.assertEqual(style_finding["fix"]["replacement"], "is None")

    def test_generic_language_analysis(self):
        js_code = "function run(x) {\n  if (x) { eval(x); }\n}\n"
        res = analyze_generic(js_code, "app.js", "javascript")
        self.assertEqual(res["filename"], "app.js")
        self.assertGreaterEqual(res["metrics"]["functions"], 1)
        self.assertTrue(any(f["rule_id"] == "JS-SEC-001" for f in res["findings"]))


class PredictorTests(unittest.TestCase):
    def test_model_cached_and_no_feature_warning(self):
        m1 = _load_model()
        m2 = _load_model()
        if m1 is not None:
            self.assertIs(m1, m2)
        with warnings.catch_warnings(record=True) as caught:
            warnings.simplefilter("always")
            pred = predict_risk(
                {"lines": 10, "functions": 1, "classes": 0, "loops": 1, "branches": 2, "calls": 3, "max_nesting": 1},
                [],
            )
        feature_warnings = [w for w in caught if "feature names" in str(w.message)]
        self.assertEqual(feature_warnings, [])
        self.assertIn("score", pred)
        self.assertIn("source", pred)


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_health_and_workspace_endpoints(self):
        health = self.client.get("/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "ok")

        files = self.client.get("/workspace/files")
        self.assertEqual(files.status_code, 200)
        self.assertGreaterEqual(len(files.json()["files"]), 1)

        blocked = self.client.get("/workspace/file", params={"path": "../README.md"})
        self.assertEqual(blocked.status_code, 404)

    def test_analyze_python_and_javascript(self):
        py_res = self.client.post("/analyze", json={
            "language": "python",
            "filename": "a.py",
            "code": "def f(x):\n    return 10 / x\n",
        })
        self.assertEqual(py_res.status_code, 200)
        self.assertIn("risk_score", py_res.json())

        js_res = self.client.post("/analyze", json={
            "language": "javascript",
            "filename": "a.js",
            "code": "function f() { return eval('1'); }\n",
        })
        self.assertEqual(js_res.status_code, 200)
        self.assertTrue(any(f["rule_id"] == "JS-SEC-001" for f in js_res.json()["findings"]))

        bad_lang = self.client.post("/analyze", json={
            "language": "brainfuck",
            "filename": "a.bf",
            "code": "+++",
        })
        self.assertEqual(bad_lang.status_code, 400)


if __name__ == "__main__":
    unittest.main()
