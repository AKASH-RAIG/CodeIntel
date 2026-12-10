const API_URL = window.location.origin;

const analyzeBtn = document.getElementById("analyzeBtn");
const languageSelect = document.getElementById("languageSelect");

let editor = null;

// Wait until Monaco has initialized.
window.monacoReady
    .then((monacoEditor) => {
        editor = monacoEditor;

        analyzeBtn.addEventListener("click", analyzeCode);

        console.log("CodeMind AI editor initialized.");
    })
    .catch((error) => {
        console.error("Monaco initialization failed:", error);

        document.getElementById("problemList").textContent =
            "Editor failed to load. Check your internet connection and refresh.";
    });


async function analyzeCode() {
    if (!editor) {
        alert("Editor is still loading.");
        return;
    }

    const code = editor.getValue();
    const language = languageSelect.value;

    if (!code.trim()) {
        alert("Please enter code first.");
        return;
    }

    // Existing backend currently supports Python only.
    if (language !== "python") {
        document.getElementById("problemList").textContent =
            "Multi-language editing is available. Bug analysis currently supports Python only.";
        return;
    }

    analyzeBtn.disabled = true;
    analyzeBtn.textContent = "Analyzing...";

    document.getElementById("problemList").textContent =
        "Analyzing your code...";

    try {
        const response = await fetch(`${API_URL}/analyze`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                language: language,
                filename: "untitled.py",
                code: code
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.detail || "Analysis failed");
        }

        displayResults(result);

    } catch (error) {
        document.getElementById("problemList").textContent =
            `Error: ${error.message}. Check that the backend is running on port 8765.`;

    } finally {
        analyzeBtn.disabled = false;
        analyzeBtn.textContent = "▶ Analyze Code";
    }
}


function displayResults(result) {
    document.getElementById("riskScore").innerHTML =
        `${result.risk_score}<small>/100</small>`;

    document.getElementById("riskFill").style.width =
        `${Math.min(100, Math.max(0, result.risk_score))}%`;

    document.getElementById("riskSource").textContent =
        `Source: ${result.risk_source}`;

    const metrics = result.metrics || {};

    document.getElementById("metrics").innerHTML = `
        <div><b>${metrics.lines ?? 0}</b><span>Lines</span></div>
        <div><b>${metrics.functions ?? 0}</b><span>Functions</span></div>
        <div><b>${metrics.loops ?? 0}</b><span>Loops</span></div>
        <div><b>${metrics.branches ?? 0}</b><span>Branches</span></div>
    `;

    const findings = result.findings || [];

    document.getElementById("problemList").innerHTML =
        findings.length
            ? findings.map(finding => `
                <div class="finding" data-line="${finding.line}">
                    <strong>${escapeHTML(finding.severity.toUpperCase())}</strong>
                    · ${escapeHTML(finding.rule_id)}
                    · ${escapeHTML(finding.message)}
                    <small>Line ${finding.line}</small>
                </div>
            `).join("")
            : "No issues detected.";

    document.querySelectorAll(".finding[data-line]").forEach(item => {
        item.addEventListener("click", () => {
            const line = Number(item.dataset.line);

            editor.revealLineInCenter(line);
            editor.setPosition({ lineNumber: line, column: 1 });
            editor.focus();
        });
    });

    const suggestions = result.optimization_suggestions || [];

    document.getElementById("optimization").innerHTML =
        suggestions.map(item => `
            <div class="finding">
                <strong>${escapeHTML(item.title)}</strong>
                <p>${escapeHTML(item.detail)}</p>
            </div>
        `).join("") || "No suggestions available.";
}


function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}
