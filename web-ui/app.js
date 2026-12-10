const DEFAULT_PYTHON_SAMPLE = `def divide(a, b):
    return a / b

print(divide(10, 0))
`;

const BUGGY_PYTHON_SAMPLE = `def calculate_average(items, divisor):
    total = 0
    for i in range(len(items)):
        for j in range(len(items)):
            if items[i] == None:
                continue
            if i == j:
                if total >= 0:
                    if divisor != 0:
                        total += items[i] / divisor
    try:
        expr = "total"
        return eval(expr)
    except:
        return total / divisor
`;

const LANGUAGE_INFO = {
    python: { icon: "🐍", ext: "py" },
    java: { icon: "☕", ext: "java" },
    cpp: { icon: "⚙", ext: "cpp" },
    c: { icon: "⚙", ext: "c" },
    javascript: { icon: "📜", ext: "js" },
    typescript: { icon: "📘", ext: "ts" },
    json: { icon: "{}", ext: "json" },
    plaintext: { icon: "📄", ext: "txt" }
};

const EXT_TO_LANG = {
    py: "python",
    java: "java",
    cpp: "cpp",
    cc: "cpp",
    c: "c",
    js: "javascript",
    ts: "typescript",
    json: "json",
    txt: "plaintext",
    md: "plaintext"
};

const SETTINGS_KEY = "codemind.settings";
const TABS_STORAGE_KEY = "codemind.tabs";
const ANALYZABLE_LANGUAGES = new Set(["python", "javascript", "typescript", "java", "c", "cpp"]);

const state = {
    editor: null,
    diffEditor: null,
    tabs: [],
    activeTabId: null,
    nextTabSeq: 1,
    activeSidebarView: "explorer",
    activeBottomPane: "problems",
    backendOnline: false,
    terminalHistory: [],
    terminalHistoryIndex: -1,
    autoAnalyzeTimer: null,
    settings: loadSettings()
};

const analyzeBtn = document.getElementById("analyzeBtn");
const languageSelect = document.getElementById("languageSelect");
const localFileInput = document.getElementById("localFileInput");
const editorTabsEl = document.getElementById("editorTabs");
const editorEmptyEl = document.getElementById("editorEmptyState");
const sidebarEl = document.getElementById("sidebar");
const bottomPanelEl = document.getElementById("bottomPanel");
const aiPanelEl = document.getElementById("aiPanel");
const statusNoticeEl = document.getElementById("statusNotice");

function getDefaultBackendUrl() {
    if (window.location.protocol === "http:" || window.location.protocol === "https:") {
        return window.location.origin;
    }
    return "http://127.0.0.1:8000";
}

function loadSettings() {
    try {
        const raw = localStorage.getItem(SETTINGS_KEY);
        const parsed = raw ? JSON.parse(raw) : {};
        return {
            backendUrl: (parsed.backendUrl || getDefaultBackendUrl()).replace(/\/+$/, ""),
            theme: parsed.theme || "vs-dark",
            fontSize: Number(parsed.fontSize) || 14,
            minimap: parsed.minimap !== undefined ? Boolean(parsed.minimap) : true,
            wordWrap: Boolean(parsed.wordWrap),
            autoAnalyze: Boolean(parsed.autoAnalyze)
        };
    } catch {
        return {
            backendUrl: getDefaultBackendUrl(),
            theme: "vs-dark",
            fontSize: 14,
            minimap: true,
            wordWrap: false,
            autoAnalyze: false
        };
    }
}

function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

function persistTabs() {
    try {
        const snapshot = state.tabs
            .filter((t) => !t.path)
            .map((t) => ({
                name: t.name,
                language: t.language,
                content: t.model ? t.model.getValue() : "",
                active: t.id === state.activeTabId
            }));
        localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(snapshot));
    } catch {
        // Ignore storage quota errors
    }
}

function loadPersistedTabs() {
    try {
        const raw = localStorage.getItem(TABS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function getApiUrl() {
    return (state.settings.backendUrl || getDefaultBackendUrl()).replace(/\/+$/, "");
}

function setStatusNotice(text) {
    if (!statusNoticeEl) return;
    statusNoticeEl.textContent = text;
    if (text) {
        clearTimeout(setStatusNotice._timer);
        setStatusNotice._timer = setTimeout(() => {
            statusNoticeEl.textContent = "";
        }, 4000);
    }
}

function logOutput(message) {
    const out = document.getElementById("outputLog");
    if (!out) return;
    const timestamp = new Date().toLocaleTimeString();
    out.textContent += `[${timestamp}] ${message}\n`;
    out.scrollTop = out.scrollHeight;
}

function appendTerminal(text, className = "") {
    const history = document.getElementById("terminalHistory");
    if (!history) return;
    const line = document.createElement("div");
    if (className) line.className = className;
    line.textContent = text;
    history.appendChild(line);
    history.scrollTop = history.scrollHeight;
}

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[ch]);
}

function getActiveTab() {
    return state.tabs.find((t) => t.id === state.activeTabId) || null;
}

function getFileIcon(language) {
    return (LANGUAGE_INFO[language] || LANGUAGE_INFO.plaintext).icon;
}

function isTabDirty(tab) {
    return Boolean(tab && tab.model && tab.model.getValue() !== tab.initialContent);
}

// ---------------- BACKEND HEALTH ----------------

async function checkBackendHealth(verbose = false) {
    const btn = document.getElementById("backendStatusBtn");
    const footer = document.getElementById("backendStatusFooter");
    const dot = document.getElementById("aiOnlineDot");
    const apiUrl = getApiUrl();

    if (btn) {
        btn.className = "status status-checking";
        btn.textContent = "● Checking Backend…";
    }

    let hostLabel = apiUrl;
    try {
        hostLabel = new URL(apiUrl).host;
    } catch {
        // Keep raw URL string
    }

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(`${apiUrl}/health`, { signal: controller.signal });
        clearTimeout(timeout);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        state.backendOnline = data.status === "ok";

        if (btn) {
            btn.className = "status";
            btn.textContent = "● Backend Connected";
        }
        if (dot) {
            dot.className = "online";
            dot.title = `Backend connected (${hostLabel})`;
        }
        if (footer) {
            footer.textContent = `Backend: ${hostLabel} (Online)`;
        }
        if (verbose) {
            logOutput(`Backend health OK at ${apiUrl}`);
            setStatusNotice("Backend connected");
        }
        return true;
    } catch (err) {
        state.backendOnline = false;
        if (btn) {
            btn.className = "status status-offline";
            btn.textContent = "● Backend Offline";
        }
        if (dot) {
            dot.className = "online offline";
            dot.title = `Backend offline (${hostLabel})`;
        }
        if (footer) {
            footer.textContent = `Backend: ${hostLabel} (Offline)`;
        }
        if (verbose) {
            logOutput(`Backend health check failed (${apiUrl}): ${err.message}`);
            setStatusNotice("Backend offline");
        }
        return false;
    }
}

// ---------------- TABS & EDITOR ----------------

function createTab({ name, path = null, language = "python", content = "", readOnly = false }) {
    if (path) {
        const existing = state.tabs.find((t) => t.path === path);
        if (existing) {
            activateTab(existing.id);
            return existing;
        }
    }

    const id = `tab-${state.nextTabSeq++}`;
    const model = monaco.editor.createModel(content, language);
    const tab = {
        id,
        name,
        path,
        language,
        initialContent: content,
        model,
        readOnly,
        analysisResult: null
    };

    model.onDidChangeContent(() => {
        renderTabs();
        renderSourceControl();
        persistTabs();
        if (state.activeSidebarView === "search") {
            runSidebarSearch();
        }
        if (state.settings.autoAnalyze && state.activeTabId === id && ANALYZABLE_LANGUAGES.has(tab.language)) {
            clearTimeout(state.autoAnalyzeTimer);
            state.autoAnalyzeTimer = setTimeout(() => {
                if (state.activeTabId === id) {
                    analyzeCode();
                }
            }, 800);
        }
    });

    state.tabs.push(tab);
    activateTab(id);
    renderSourceControl();
    persistTabs();
    return tab;
}

function activateTab(tabId) {
    const tab = state.tabs.find((t) => t.id === tabId);
    if (!tab || !state.editor) return;

    state.activeTabId = tabId;
    state.editor.setModel(tab.model);
    state.editor.updateOptions({ readOnly: Boolean(tab.readOnly) });
    editorEmptyEl.hidden = true;

    languageSelect.value = tab.language;
    updateStatusLanguage(tab.language);
    renderTabs();
    highlightExplorerPath(tab.path);

    if (tab.analysisResult) {
        displayResults(tab.analysisResult, tab);
    } else {
        resetAnalysisPanels();
        monaco.editor.setModelMarkers(tab.model, "codemind", []);
    }

    state.editor.focus();
}

function closeTab(tabId) {
    const index = state.tabs.findIndex((t) => t.id === tabId);
    if (index === -1) return;

    const [removed] = state.tabs.splice(index, 1);
    if (removed.model) {
        removed.model.dispose();
    }

    if (state.activeTabId === tabId) {
        if (state.tabs.length > 0) {
            const next = state.tabs[Math.min(index, state.tabs.length - 1)];
            activateTab(next.id);
        } else {
            state.activeTabId = null;
            state.editor.setModel(null);
            editorEmptyEl.hidden = false;
            highlightExplorerPath(null);
            resetAnalysisPanels();
        }
    }

    renderTabs();
    renderSourceControl();
    persistTabs();
}

function renderTabs() {
    editorTabsEl.innerHTML = state.tabs.map((tab) => {
        const activeClass = tab.id === state.activeTabId ? " active" : "";
        const dirtyDot = isTabDirty(tab) ? `<span class="tab-dirty" title="Modified">●</span>` : "";
        return `
            <div class="tab${activeClass}" data-tab-id="${tab.id}" title="${escapeHTML(tab.path || tab.name)}">
                <span>${getFileIcon(tab.language)} ${escapeHTML(tab.name)}</span>
                ${dirtyDot}
                <button type="button" class="tab-close" data-close-tab="${tab.id}" title="Close">×</button>
            </div>
        `;
    }).join("");

    editorTabsEl.querySelectorAll(".tab[data-tab-id]").forEach((tabEl) => {
        tabEl.addEventListener("click", () => {
            activateTab(tabEl.dataset.tabId);
        });
    });

    editorTabsEl.querySelectorAll("[data-close-tab]").forEach((closeBtn) => {
        closeBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            closeTab(closeBtn.dataset.closeTab);
        });
    });
}

function highlightExplorerPath(path) {
    document.querySelectorAll(".explorer .file[data-path]").forEach((el) => {
        el.classList.toggle("selected", Boolean(path && el.dataset.path === path));
    });
}

function updateStatusLanguage(language) {
    const el = document.getElementById("currentLanguage");
    if (el) {
        el.textContent = `${language.toUpperCase()} · UTF-8`;
    }
}

// ---------------- WORKSPACE & LOCAL FILES ----------------

async function openWorkspaceFile(path, fallbackLang = "python") {
    const existing = state.tabs.find((t) => t.path === path);
    if (existing) {
        activateTab(existing.id);
        return;
    }

    try {
        const res = await fetch(`${getApiUrl()}/workspace/file?path=${encodeURIComponent(path)}`);
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.detail || `HTTP ${res.status}`);
        }
        const data = await res.json();
        createTab({
            name: data.name,
            path: data.path,
            language: data.language || fallbackLang,
            content: data.content,
            readOnly: Boolean(data.binary)
        });
        logOutput(`Opened workspace file: ${data.path}`);
        setStatusNotice(`Opened ${data.name}`);
    } catch (error) {
        logOutput(`Could not open ${path}: ${error.message}`);
        setStatusNotice("Backend required to load workspace files");
        switchBottomPane("output");
    }
}

function openNewUntitledTab(name = null, language = "python", content = "") {
    const untitledCount = state.tabs.filter((t) => !t.path).length + 1;
    const ext = (LANGUAGE_INFO[language] || LANGUAGE_INFO.python).ext;
    createTab({
        name: name || `untitled_${untitledCount}.${ext}`,
        language,
        content
    });
}

function triggerOpenLocalFile() {
    localFileInput.value = "";
    localFileInput.click();
}

function handleLocalFileSelected(event) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        const ext = file.name.split(".").pop().toLowerCase();
        const language = EXT_TO_LANG[ext] || "plaintext";
        createTab({
            name: file.name,
            language,
            content: String(reader.result || "")
        });
        logOutput(`Opened local file: ${file.name}`);
        setStatusNotice(`Loaded ${file.name}`);
    };
    reader.readAsText(file);
}

function downloadActiveTab() {
    const tab = getActiveTab();
    if (!tab) {
        setStatusNotice("No active file to download");
        return;
    }
    const blob = new Blob([tab.model.getValue()], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = tab.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setStatusNotice(`Downloaded ${tab.name}`);
}

// ---------------- CODE ANALYSIS ----------------

async function analyzeCode() {
    const tab = getActiveTab();
    if (!state.editor || !tab) {
        setStatusNotice("Open a file first");
        return;
    }

    const code = tab.model.getValue();
    const language = tab.language;

    if (!code.trim()) {
        setStatusNotice("Enter some code before analyzing");
        return;
    }

    if (!ANALYZABLE_LANGUAGES.has(language)) {
        switchBottomPane("problems");
        document.getElementById("problemList").textContent =
            `Analysis supports Python, JavaScript, TypeScript, Java, C, and C++. '${language}' is open in view-only mode.`;
        document.getElementById("problemsCount").textContent = "0";
        return;
    }

    analyzeBtn.disabled = true;
    analyzeBtn.textContent = "Analyzing...";
    document.getElementById("problemList").textContent = "Analyzing your code...";
    logOutput(`Analyzing ${tab.name} (${language})...`);

    try {
        const response = await fetch(`${getApiUrl()}/analyze`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                language,
                filename: tab.name,
                code
            })
        });

        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.detail || "Analysis failed");
        }

        tab.analysisResult = result;
        displayResults(result, tab);
        checkBackendHealth(false);
        logOutput(`Analysis complete for ${tab.name}: ${result.summary} (Risk ${result.risk_score}/100 via ${result.risk_source})`);
        setStatusNotice(`Analysis complete (${result.findings?.length || 0} findings)`);
    } catch (error) {
        switchBottomPane("problems");
        document.getElementById("problemList").textContent =
            `Error: ${error.message}. Check that the backend is running at ${getApiUrl()}.`;
        logOutput(`Analysis failed for ${tab.name}: ${error.message}`);
        checkBackendHealth(false);
    } finally {
        analyzeBtn.disabled = false;
        analyzeBtn.textContent = "▶ Analyze Code";
    }
}

function resetAnalysisPanels() {
    const riskScoreEl = document.getElementById("riskScore");
    riskScoreEl.className = "risk-number";
    riskScoreEl.innerHTML = `--<small>/100</small>`;

    const fill = document.getElementById("riskFill");
    fill.style.width = "0%";
    fill.style.backgroundColor = "#e8b75b";

    document.getElementById("riskSource").textContent = "Waiting for analysis";
    document.getElementById("metrics").innerHTML = `
        <div><b>--</b><span>Lines</span></div>
        <div><b>--</b><span>Functions</span></div>
        <div><b>--</b><span>Loops</span></div>
        <div><b>--</b><span>Branches</span></div>
    `;
    document.getElementById("optimization").innerHTML =
        `<p class="muted">Run analysis to see suggestions.</p>`;
    document.getElementById("problemList").textContent = "No analysis performed yet.";
    document.getElementById("problemsCount").textContent = "0";
}

function displayResults(result, tab) {
    const score = Math.min(100, Math.max(0, Number(result.risk_score) || 0));
    const riskLevel = score >= 70 ? "high" : score >= 35 ? "medium" : "low";
    const riskColor = score >= 70 ? "#f48771" : score >= 35 ? "#e8b75b" : "#4ec98b";

    const riskScoreEl = document.getElementById("riskScore");
    riskScoreEl.className = `risk-number risk-${riskLevel}`;
    riskScoreEl.innerHTML = `${score}<small>/100</small>`;

    const riskFillEl = document.getElementById("riskFill");
    riskFillEl.style.width = `${score}%`;
    riskFillEl.style.backgroundColor = riskColor;

    document.getElementById("riskSource").textContent = `Source: ${result.risk_source}`;

    const metrics = result.metrics || {};
    document.getElementById("metrics").innerHTML = `
        <div><b>${metrics.lines ?? 0}</b><span>Lines</span></div>
        <div><b>${metrics.functions ?? 0}</b><span>Functions</span></div>
        <div><b>${metrics.loops ?? 0}</b><span>Loops</span></div>
        <div><b>${metrics.branches ?? 0}</b><span>Branches</span></div>
        <div><b>${metrics.calls ?? 0}</b><span>Calls</span></div>
        <div><b>${metrics.max_nesting ?? 0}</b><span>Max Nesting</span></div>
    `;

    const findings = result.findings || [];
    document.getElementById("problemsCount").textContent = String(findings.length);

    document.getElementById("problemList").innerHTML = findings.length
        ? findings.map((f, idx) => {
            const sev = (f.severity || "info").toLowerCase();
            const fixBtn = f.fix
                ? `<button type="button" class="apply-fix-btn" data-fix-idx="${idx}" title="${escapeHTML(f.fix.title || "Apply fix")}">Apply Fix</button>`
                : "";
            return `
                <div class="finding finding-row" data-line="${f.line || 1}" data-col="${(f.column || 0) + 1}">
                    <div>
                        <strong class="sev-${escapeHTML(sev)}">${escapeHTML(sev.toUpperCase())}</strong>
                        · ${escapeHTML(f.rule_id)}
                        · ${escapeHTML(f.message)}
                        <small>Line ${f.line || 1} — ${escapeHTML(f.suggestion || "")}</small>
                    </div>
                    ${fixBtn}
                </div>
            `;
        }).join("")
        : "No issues detected.";

    document.querySelectorAll("#problemList .finding[data-line]").forEach((item) => {
        item.addEventListener("click", () => {
            jumpToEditorLine(Number(item.dataset.line), Number(item.dataset.col || 1));
        });
    });

    document.querySelectorAll("#problemList .apply-fix-btn[data-fix-idx]").forEach((btn) => {
        btn.addEventListener("click", (event) => {
            event.stopPropagation();
            const finding = findings[Number(btn.dataset.fixIdx)];
            if (finding?.fix && tab?.model) {
                applyQuickFix(tab, finding.fix);
            }
        });
    });

    if (tab?.model) {
        const markers = findings.map((f) => {
            const line = Math.max(1, Math.min(f.line || 1, tab.model.getLineCount()));
            const startCol = Math.max(1, (f.column || 0) + 1);
            const maxCol = tab.model.getLineMaxColumn(line);
            const sev = f.severity === "error"
                ? monaco.MarkerSeverity.Error
                : f.severity === "warning"
                    ? monaco.MarkerSeverity.Warning
                    : monaco.MarkerSeverity.Info;
            return {
                severity: sev,
                startLineNumber: line,
                startColumn: Math.min(startCol, maxCol),
                endLineNumber: line,
                endColumn: maxCol,
                message: `${f.message} (${f.rule_id})`,
                source: "CodeMind AI"
            };
        });
        monaco.editor.setModelMarkers(tab.model, "codemind", markers);
    }

    const suggestions = result.optimization_suggestions || [];
    document.getElementById("optimization").innerHTML = suggestions.length
        ? suggestions.map((item) => `
            <div class="opt-card" data-line="${item.line || 1}">
                <strong>${escapeHTML(item.title)}</strong>
                <p>${escapeHTML(item.detail)}</p>
            </div>
        `).join("")
        : `<p class="muted">No suggestions available.</p>`;

    document.querySelectorAll("#optimization .opt-card[data-line]").forEach((card) => {
        card.addEventListener("click", () => {
            jumpToEditorLine(Number(card.dataset.line), 1);
        });
    });
}

function applyQuickFix(tab, fix) {
    if (!tab?.model || tab.readOnly) {
        setStatusNotice("Cannot edit read-only file");
        return;
    }
    const line = Math.max(1, Math.min(fix.line || 1, tab.model.getLineCount()));
    const range = new monaco.Range(line, (fix.start_col || 0) + 1, line, (fix.end_col || 0) + 1);
    tab.model.pushEditOperations([], [{ range, text: fix.replacement }], () => null);
    setStatusNotice(`Applied fix: ${fix.title || fix.replacement}`);
    logOutput(`Applied quick fix on line ${line} in ${tab.name}`);
    analyzeCode();
}

function jumpToEditorLine(line, column = 1) {
    if (!state.editor || !state.editor.getModel()) return;
    const safeLine = Math.max(1, Math.min(line, state.editor.getModel().getLineCount()));
    state.editor.revealLineInCenter(safeLine);
    state.editor.setPosition({ lineNumber: safeLine, column: Math.max(1, column) });
    state.editor.focus();
}

// ---------------- SIDEBAR VIEWS ----------------

function activateSidebarView(viewName) {
    const isSame = state.activeSidebarView === viewName && !sidebarEl.classList.contains("hidden-panel");
    if (isSame) {
        sidebarEl.classList.add("hidden-panel");
        document.querySelectorAll(".activity[data-view]").forEach((b) => b.classList.remove("active"));
        return;
    }

    sidebarEl.classList.remove("hidden-panel");
    state.activeSidebarView = viewName;

    document.querySelectorAll(".activity[data-view]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.view === viewName);
    });
    document.querySelectorAll(".sidebar-view").forEach((view) => {
        view.classList.toggle("active", view.id === `view-${viewName}`);
    });

    if (viewName === "search") {
        document.getElementById("searchInput").focus();
        runSidebarSearch();
    } else if (viewName === "source-control") {
        renderSourceControl();
    }
}

function runSidebarSearch() {
    const query = document.getElementById("searchInput").value;
    const caseSensitive = document.getElementById("searchCaseSensitive").checked;
    const resultsEl = document.getElementById("searchResults");

    if (!query) {
        resultsEl.innerHTML = `<span class="muted">Type to search across open tabs.</span>`;
        return;
    }

    const needle = caseSensitive ? query : query.toLowerCase();
    const matches = [];

    for (const tab of state.tabs) {
        const lines = tab.model.getLinesContent();
        lines.forEach((lineText, idx) => {
            const hay = caseSensitive ? lineText : lineText.toLowerCase();
            if (hay.includes(needle)) {
                matches.push({
                    tabId: tab.id,
                    name: tab.name,
                    line: idx + 1,
                    preview: lineText.trim() || "(blank line)"
                });
            }
        });
    }

    if (!matches.length) {
        resultsEl.innerHTML = `<span class="muted">No matches in open tabs.</span>`;
        return;
    }

    resultsEl.innerHTML = matches.slice(0, 60).map((m) => `
        <button type="button" class="sidebar-item-card" data-tab-id="${m.tabId}" data-line="${m.line}">
            <strong>${escapeHTML(m.name)} : ${m.line}</strong>
            <small>${escapeHTML(m.preview)}</small>
        </button>
    `).join("");

    resultsEl.querySelectorAll("[data-tab-id]").forEach((card) => {
        card.addEventListener("click", () => {
            activateTab(card.dataset.tabId);
            jumpToEditorLine(Number(card.dataset.line), 1);
        });
    });
}

function renderSourceControl() {
    const listEl = document.getElementById("sourceControlList");
    if (!listEl) return;

    const modified = state.tabs.filter(isTabDirty);
    if (!modified.length) {
        listEl.innerHTML = `<p class="muted">No modified files.</p>`;
        return;
    }

    listEl.innerHTML = modified.map((tab) => {
        const origLines = tab.initialContent.split("\n").length;
        const curLines = tab.model.getLineCount();
        const delta = curLines - origLines;
        const deltaLabel = delta === 0 ? "edited" : delta > 0 ? `+${delta} lines` : `${delta} lines`;
        return `
            <div class="sidebar-item-card" data-sc-tab="${tab.id}">
                <strong>${escapeHTML(tab.name)}</strong>
                <small>${escapeHTML(deltaLabel)}</small>
                <div class="sc-actions">
                    <button type="button" class="toolbar-btn" data-sc-open="${tab.id}">Open</button>
                    <button type="button" class="toolbar-btn" data-sc-diff="${tab.id}">Diff</button>
                    <button type="button" class="toolbar-btn" data-sc-revert="${tab.id}">Revert</button>
                </div>
            </div>
        `;
    }).join("");

    listEl.querySelectorAll("[data-sc-open]").forEach((btn) => {
        btn.addEventListener("click", () => activateTab(btn.dataset.scOpen));
    });

    listEl.querySelectorAll("[data-sc-diff]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const tab = state.tabs.find((t) => t.id === btn.dataset.scDiff);
            if (tab) openDiffModal(tab);
        });
    });

    listEl.querySelectorAll("[data-sc-revert]").forEach((btn) => {
        btn.addEventListener("click", () => {
            const tab = state.tabs.find((t) => t.id === btn.dataset.scRevert);
            if (tab) {
                tab.model.setValue(tab.initialContent);
                renderTabs();
                renderSourceControl();
                setStatusNotice(`Reverted ${tab.name}`);
            }
        });
    });
}

function openDiffModal(tab) {
    const modal = document.getElementById("diffModal");
    const container = document.getElementById("diffEditorContainer");
    const title = document.getElementById("diffModalTitle");
    if (!modal || !container || !window.monaco) return;

    title.textContent = `Diff: ${tab.name} (Original ↔ Current)`;
    modal.hidden = false;

    if (state.diffEditor) {
        const oldModel = state.diffEditor.getModel();
        state.diffEditor.dispose();
        oldModel?.original?.dispose();
        oldModel?.modified?.dispose();
        state.diffEditor = null;
    }

    state.diffEditor = monaco.editor.createDiffEditor(container, {
        theme: state.settings.theme || "vs-dark",
        automaticLayout: true,
        readOnly: true,
        renderSideBySide: true
    });
    state.diffEditor.setModel({
        original: monaco.editor.createModel(tab.initialContent, tab.language),
        modified: monaco.editor.createModel(tab.model.getValue(), tab.language)
    });
}

function closeDiffModal() {
    const modal = document.getElementById("diffModal");
    if (modal) modal.hidden = true;
    if (state.diffEditor) {
        const oldModel = state.diffEditor.getModel();
        state.diffEditor.dispose();
        oldModel?.original?.dispose();
        oldModel?.modified?.dispose();
        state.diffEditor = null;
    }
}

function initSettingsPanel() {
    const urlInput = document.getElementById("settingBackendUrl");
    const themeSelect = document.getElementById("settingTheme");
    const fontInput = document.getElementById("settingFontSize");
    const minimapCb = document.getElementById("settingMinimap");
    const wrapCb = document.getElementById("settingWordWrap");
    const autoAnalyzeCb = document.getElementById("settingAutoAnalyze");

    urlInput.value = state.settings.backendUrl;
    themeSelect.value = state.settings.theme;
    fontInput.value = String(state.settings.fontSize);
    minimapCb.checked = state.settings.minimap;
    wrapCb.checked = state.settings.wordWrap;
    autoAnalyzeCb.checked = state.settings.autoAnalyze;

    urlInput.addEventListener("change", () => {
        state.settings.backendUrl = (urlInput.value.trim() || getDefaultBackendUrl()).replace(/\/+$/, "");
        urlInput.value = state.settings.backendUrl;
        saveSettings();
        checkBackendHealth(true);
    });

    document.getElementById("testBackendBtn").addEventListener("click", () => {
        state.settings.backendUrl = (urlInput.value.trim() || getDefaultBackendUrl()).replace(/\/+$/, "");
        saveSettings();
        checkBackendHealth(true);
    });

    themeSelect.addEventListener("change", () => {
        state.settings.theme = themeSelect.value;
        saveSettings();
        if (window.monaco) monaco.editor.setTheme(state.settings.theme);
    });

    fontInput.addEventListener("change", () => {
        const size = Math.max(10, Math.min(24, Number(fontInput.value) || 14));
        state.settings.fontSize = size;
        fontInput.value = String(size);
        saveSettings();
        state.editor?.updateOptions({ fontSize: size });
    });

    minimapCb.addEventListener("change", () => {
        state.settings.minimap = minimapCb.checked;
        saveSettings();
        state.editor?.updateOptions({ minimap: { enabled: state.settings.minimap } });
    });

    wrapCb.addEventListener("change", () => {
        state.settings.wordWrap = wrapCb.checked;
        saveSettings();
        state.editor?.updateOptions({ wordWrap: state.settings.wordWrap ? "on" : "off" });
    });

    autoAnalyzeCb.addEventListener("change", () => {
        state.settings.autoAnalyze = autoAnalyzeCb.checked;
        saveSettings();
        setStatusNotice(state.settings.autoAnalyze ? "Auto-analyze enabled" : "Auto-analyze disabled");
    });
}

function initResizers() {
    function attachResizer(resizerId, axis, onDrag) {
        const el = document.getElementById(resizerId);
        if (!el) return;
        el.addEventListener("mousedown", (startEvent) => {
            startEvent.preventDefault();
            el.classList.add("dragging");
            const startPos = axis === "x" ? startEvent.clientX : startEvent.clientY;

            const onMove = (moveEvent) => {
                const curPos = axis === "x" ? moveEvent.clientX : moveEvent.clientY;
                onDrag(curPos - startPos, moveEvent);
            };
            const onUp = () => {
                el.classList.remove("dragging");
                document.removeEventListener("mousemove", onMove);
                document.removeEventListener("mouseup", onUp);
            };
            document.addEventListener("mousemove", onMove);
            document.addEventListener("mouseup", onUp);
        });
    }

    let baseSidebarWidth = 235;
    document.getElementById("sidebarResizer")?.addEventListener("mousedown", () => {
        baseSidebarWidth = sidebarEl.getBoundingClientRect().width;
    });
    attachResizer("sidebarResizer", "x", (dx) => {
        const next = Math.max(150, Math.min(460, baseSidebarWidth + dx));
        sidebarEl.style.width = `${next}px`;
    });

    let baseBottomHeight = 195;
    document.getElementById("bottomResizer")?.addEventListener("mousedown", () => {
        baseBottomHeight = bottomPanelEl.getBoundingClientRect().height;
    });
    attachResizer("bottomResizer", "y", (dy) => {
        const next = Math.max(100, Math.min(480, baseBottomHeight - dy));
        bottomPanelEl.style.height = `${next}px`;
    });

    let baseAiWidth = 290;
    document.getElementById("aiResizer")?.addEventListener("mousedown", () => {
        baseAiWidth = aiPanelEl.getBoundingClientRect().width;
    });
    attachResizer("aiResizer", "x", (dx) => {
        const next = Math.max(210, Math.min(480, baseAiWidth - dx));
        aiPanelEl.style.width = `${next}px`;
    });
}

// ---------------- BOTTOM PANEL & TERMINAL ----------------

function switchBottomPane(paneName) {
    bottomPanelEl.classList.remove("hidden-panel");
    state.activeBottomPane = paneName;

    document.querySelectorAll(".bottom-tab[data-panel]").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.panel === paneName);
    });
    document.querySelectorAll(".bottom-pane").forEach((pane) => {
        pane.classList.toggle("active", pane.id === `pane-${paneName}`);
    });

    if (paneName === "terminal") {
        document.getElementById("terminalInput").focus();
    }
}

async function runTerminalCommand(raw) {
    const cmd = raw.trim();
    appendTerminal(`codemind> ${cmd}`, "terminal-line-cmd");
    if (!cmd) return;

    state.terminalHistory.push(cmd);
    state.terminalHistoryIndex = state.terminalHistory.length;

    const [verb, ...rest] = cmd.split(/\s+/);
    const arg = rest.join(" ");

    switch (verb.toLowerCase()) {
        case "help":
            appendTerminal("Commands: help | health | analyze | files | open <path> | new [name] | lang <id> | metrics | clear");
            break;
        case "clear":
            document.getElementById("terminalHistory").innerHTML = "";
            break;
        case "health": {
            const ok = await checkBackendHealth(true);
            appendTerminal(ok ? `Backend OK (${getApiUrl()})` : `Backend unreachable (${getApiUrl()})`, ok ? "" : "terminal-line-err");
            break;
        }
        case "analyze":
            await analyzeCode();
            break;
        case "files": {
            try {
                const res = await fetch(`${getApiUrl()}/workspace/files`);
                const data = await res.json();
                (data.files || []).forEach((f) => appendTerminal(`  ${f.path} (${f.size} bytes)`));
            } catch (e) {
                appendTerminal(`Failed to list workspace files: ${e.message}`, "terminal-line-err");
            }
            break;
        }
        case "open":
            if (!arg) {
                appendTerminal("Usage: open app/main.py", "terminal-line-err");
            } else {
                await openWorkspaceFile(arg);
            }
            break;
        case "new":
            openNewUntitledTab(arg || null);
            appendTerminal(`Created new tab${arg ? `: ${arg}` : ""}`);
            break;
        case "lang":
            if (LANGUAGE_INFO[arg]) {
                languageSelect.value = arg;
                languageSelect.dispatchEvent(new Event("change"));
                appendTerminal(`Language set to ${arg}`);
            } else {
                appendTerminal(`Unknown language '${arg}'. Valid: ${Object.keys(LANGUAGE_INFO).join(", ")}`, "terminal-line-err");
            }
            break;
        case "metrics": {
            const tab = getActiveTab();
            if (tab?.analysisResult?.metrics) {
                appendTerminal(JSON.stringify(tab.analysisResult.metrics, null, 2));
            } else {
                appendTerminal("No metrics yet for active tab. Run 'analyze' first.");
            }
            break;
        }
        default:
            appendTerminal(`Unknown command '${verb}'. Type 'help' for commands.`, "terminal-line-err");
    }
}

// ---------------- TOP MENUBAR ----------------

function closeAllMenus() {
    document.querySelectorAll(".menu-item.open").forEach((item) => {
        item.classList.remove("open");
        item.querySelector(".menu-trigger")?.setAttribute("aria-expanded", "false");
    });
}

function executeMenuCommand(cmd) {
    closeAllMenus();
    const tab = getActiveTab();

    switch (cmd) {
        case "file.new":
            openNewUntitledTab();
            break;
        case "file.openLocal":
            triggerOpenLocalFile();
            break;
        case "file.loadSample":
            openNewUntitledTab("buggy_sample.py", "python", BUGGY_PYTHON_SAMPLE);
            break;
        case "file.download":
            downloadActiveTab();
            break;
        case "file.closeTab":
            if (tab) closeTab(tab.id);
            break;
        case "edit.undo":
            state.editor?.focus();
            state.editor?.trigger("menu", "undo", null);
            break;
        case "edit.redo":
            state.editor?.focus();
            state.editor?.trigger("menu", "redo", null);
            break;
        case "edit.find":
            state.editor?.focus();
            state.editor?.trigger("menu", "actions.find", null);
            break;
        case "edit.replace":
            state.editor?.focus();
            state.editor?.trigger("menu", "editor.action.startFindReplaceAction", null);
            break;
        case "edit.clear":
            if (tab && !tab.readOnly) {
                tab.model.setValue("");
            }
            break;
        case "selection.selectAll":
            if (state.editor && tab) {
                state.editor.focus();
                state.editor.setSelection(tab.model.getFullModelRange());
            }
            break;
        case "selection.copyLineDown":
            state.editor?.focus();
            state.editor?.trigger("menu", "editor.action.copyLinesDownAction", null);
            break;
        case "selection.toggleComment":
            state.editor?.focus();
            state.editor?.trigger("menu", "editor.action.commentLine", null);
            break;
        case "view.toggleSidebar":
            sidebarEl.classList.toggle("hidden-panel");
            break;
        case "view.toggleBottomPanel":
            bottomPanelEl.classList.toggle("hidden-panel");
            break;
        case "view.toggleAiPanel":
            aiPanelEl.classList.toggle("hidden-panel");
            break;
        case "view.toggleMinimap": {
            state.settings.minimap = !state.settings.minimap;
            document.getElementById("settingMinimap").checked = state.settings.minimap;
            saveSettings();
            state.editor?.updateOptions({ minimap: { enabled: state.settings.minimap } });
            break;
        }
        case "view.toggleWordWrap": {
            state.settings.wordWrap = !state.settings.wordWrap;
            document.getElementById("settingWordWrap").checked = state.settings.wordWrap;
            saveSettings();
            state.editor?.updateOptions({ wordWrap: state.settings.wordWrap ? "on" : "off" });
            break;
        }
        case "run.analyze":
            analyzeCode();
            break;
        case "run.health":
            checkBackendHealth(true);
            switchBottomPane("output");
            break;
        case "run.openTerminal":
            switchBottomPane("terminal");
            break;
    }
}

function wireEvents() {
    // Analyze button
    analyzeBtn.addEventListener("click", analyzeCode);

    // Language select
    languageSelect.addEventListener("change", () => {
        const tab = getActiveTab();
        if (!tab) return;
        const lang = languageSelect.value;
        tab.language = lang;
        monaco.editor.setModelLanguage(tab.model, lang);

        if (!tab.path && tab.name.startsWith("untitled")) {
            const ext = (LANGUAGE_INFO[lang] || LANGUAGE_INFO.plaintext).ext;
            tab.name = tab.name.replace(/\.[^.]+$/, "") + "." + ext;
        }
        updateStatusLanguage(lang);
        renderTabs();
    });

    // Top menubar triggers & actions
    document.querySelectorAll(".menu-trigger").forEach((trigger) => {
        trigger.addEventListener("click", (event) => {
            event.stopPropagation();
            const item = trigger.closest(".menu-item");
            const wasOpen = item.classList.contains("open");
            closeAllMenus();
            if (!wasOpen) {
                item.classList.add("open");
                trigger.setAttribute("aria-expanded", "true");
            }
        });

        trigger.addEventListener("mouseenter", () => {
            if (document.querySelector(".menu-item.open")) {
                const item = trigger.closest(".menu-item");
                closeAllMenus();
                item.classList.add("open");
                trigger.setAttribute("aria-expanded", "true");
            }
        });
    });

    document.querySelectorAll(".menu-action[data-cmd]").forEach((btn) => {
        btn.addEventListener("click", () => executeMenuCommand(btn.dataset.cmd));
    });

    document.addEventListener("click", closeAllMenus);

    // Brand click -> reset to main workspace explorer
    document.getElementById("brandHome").addEventListener("click", () => {
        if (sidebarEl.classList.contains("hidden-panel") || state.activeSidebarView !== "explorer") {
            activateSidebarView("explorer");
        }
    });

    // Activity bar
    document.querySelectorAll(".activity[data-view]").forEach((btn) => {
        btn.addEventListener("click", () => activateSidebarView(btn.dataset.view));
    });

    // Explorer folders
    document.querySelectorAll(".folder[data-folder]").forEach((folderBtn) => {
        folderBtn.addEventListener("click", () => {
            const expanded = folderBtn.getAttribute("aria-expanded") === "true";
            folderBtn.setAttribute("aria-expanded", String(!expanded));
            const items = document.querySelector(`.folder-items[data-folder-items="${folderBtn.dataset.folder}"]`);
            items?.classList.toggle("collapsed", expanded);
        });
    });

    // Explorer files
    document.querySelectorAll(".explorer .file[data-path]").forEach((fileBtn) => {
        fileBtn.addEventListener("click", () => {
            openWorkspaceFile(fileBtn.dataset.path, fileBtn.dataset.lang);
        });
    });

    // New/Open/Sample/Download buttons
    document.getElementById("newTabBtn").addEventListener("click", () => openNewUntitledTab());
    document.getElementById("newFileSidebarBtn").addEventListener("click", () => openNewUntitledTab());
    document.getElementById("openLocalSidebarBtn").addEventListener("click", triggerOpenLocalFile);
    document.getElementById("openFileBtn").addEventListener("click", triggerOpenLocalFile);
    document.getElementById("downloadBtn").addEventListener("click", downloadActiveTab);
    document.getElementById("sampleBtn").addEventListener("click", () => {
        openNewUntitledTab("buggy_sample.py", "python", BUGGY_PYTHON_SAMPLE);
    });

    // Empty state actions
    document.getElementById("emptyNewBtn").addEventListener("click", () => openNewUntitledTab());
    document.getElementById("emptySampleBtn").addEventListener("click", () => {
        openNewUntitledTab("buggy_sample.py", "python", BUGGY_PYTHON_SAMPLE);
    });
    document.getElementById("emptyMainBtn").addEventListener("click", () => {
        openWorkspaceFile("app/main.py", "python");
    });

    localFileInput.addEventListener("change", handleLocalFileSelected);

    // Search sidebar
    document.getElementById("searchInput").addEventListener("input", runSidebarSearch);
    document.getElementById("searchCaseSensitive").addEventListener("change", runSidebarSearch);

    // Bottom tabs & actions
    document.querySelectorAll(".bottom-tab[data-panel]").forEach((btn) => {
        btn.addEventListener("click", () => switchBottomPane(btn.dataset.panel));
    });

    document.getElementById("collapseBottomBtn").addEventListener("click", () => {
        bottomPanelEl.classList.add("hidden-panel");
    });

    document.getElementById("clearBottomBtn").addEventListener("click", () => {
        if (state.activeBottomPane === "problems") {
            const tab = getActiveTab();
            if (tab?.model) monaco.editor.setModelMarkers(tab.model, "codemind", []);
            document.getElementById("problemList").textContent = "Cleared.";
            document.getElementById("problemsCount").textContent = "0";
        } else if (state.activeBottomPane === "output") {
            document.getElementById("outputLog").textContent = "";
        } else if (state.activeBottomPane === "terminal") {
            document.getElementById("terminalHistory").innerHTML = "";
        }
    });

    // Terminal input & command history
    const terminalInput = document.getElementById("terminalInput");
    document.getElementById("terminalForm").addEventListener("submit", (event) => {
        event.preventDefault();
        const value = terminalInput.value;
        terminalInput.value = "";
        runTerminalCommand(value);
    });

    terminalInput.addEventListener("keydown", (event) => {
        if (event.key === "ArrowUp" && state.terminalHistory.length) {
            event.preventDefault();
            state.terminalHistoryIndex = Math.max(0, state.terminalHistoryIndex - 1);
            terminalInput.value = state.terminalHistory[state.terminalHistoryIndex] || "";
        } else if (event.key === "ArrowDown" && state.terminalHistory.length) {
            event.preventDefault();
            state.terminalHistoryIndex = Math.min(state.terminalHistory.length, state.terminalHistoryIndex + 1);
            terminalInput.value = state.terminalHistory[state.terminalHistoryIndex] || "";
        }
    });

    // Status indicators
    document.getElementById("backendStatusBtn").addEventListener("click", () => checkBackendHealth(true));
    document.getElementById("backendStatusFooter").addEventListener("click", () => activateSidebarView("settings"));
    document.getElementById("currentLanguage").addEventListener("click", () => languageSelect.focus());
    document.getElementById("cursorPosition").addEventListener("click", () => {
        state.editor?.focus();
        state.editor?.trigger("status", "editor.action.gotoLine", null);
    });

    // Global keyboard shortcuts
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeAllMenus();
            closeDiffModal();
        } else if (event.ctrlKey && event.key === "Enter") {
            event.preventDefault();
            analyzeCode();
        } else if (event.ctrlKey && event.key.toLowerCase() === "s") {
            event.preventDefault();
            downloadActiveTab();
        } else if (event.ctrlKey && event.key.toLowerCase() === "o") {
            event.preventDefault();
            triggerOpenLocalFile();
        } else if (event.ctrlKey && event.key.toLowerCase() === "b") {
            event.preventDefault();
            sidebarEl.classList.toggle("hidden-panel");
        } else if (event.ctrlKey && event.key.toLowerCase() === "j") {
            event.preventDefault();
            bottomPanelEl.classList.toggle("hidden-panel");
        }
    });

    document.getElementById("closeDiffModalBtn")?.addEventListener("click", closeDiffModal);
    document.getElementById("diffModal")?.addEventListener("click", (event) => {
        if (event.target.id === "diffModal") closeDiffModal();
    });

    initSettingsPanel();
    initResizers();
}

// ---------------- BOOTSTRAP ----------------

window.monacoReady
    .then((monacoEditor) => {
        state.editor = monacoEditor;
        wireEvents();

        const restored = loadPersistedTabs();
        if (restored.length > 0) {
            let activeRestoredId = null;
            restored.forEach((item) => {
                const created = createTab({
                    name: item.name || "untitled.py",
                    language: item.language || "python",
                    content: item.content ?? ""
                });
                if (item.active) activeRestoredId = created.id;
            });
            if (activeRestoredId) activateTab(activeRestoredId);
        } else {
            createTab({
                name: "untitled_1.py",
                language: "python",
                content: DEFAULT_PYTHON_SAMPLE
            });
        }

        appendTerminal("CodeMind AI Terminal ready. Type 'help' for available commands.");
        logOutput("CodeMind AI editor initialized.");
        checkBackendHealth(true);
    })
    .catch((error) => {
        console.error("Monaco initialization failed:", error);
        document.getElementById("problemList").textContent =
            "Editor failed to load. Check your internet connection and refresh.";
    });
