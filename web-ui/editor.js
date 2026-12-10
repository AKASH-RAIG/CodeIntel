const MONACO_VERSION = "0.52.2";
const MONACO_BASE = `https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/${MONACO_VERSION}/min/`;

function loadSavedEditorSettings() {
    try {
        const raw = localStorage.getItem("codemind.settings");
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

window.monacoReady = new Promise((resolve, reject) => {
    if (typeof require === "undefined") {
        reject(new Error("Monaco loader could not be loaded."));
        return;
    }

    window.MonacoEnvironment = {
        getWorkerUrl: function () {
            const workerCode = `
                self.MonacoEnvironment = {
                    baseUrl: '${MONACO_BASE}'
                };
                importScripts('${MONACO_BASE}vs/base/worker/workerMain.js');
            `;
            return "data:text/javascript;charset=utf-8," + encodeURIComponent(workerCode);
        }
    };

    require.config({
        paths: {
            vs: MONACO_BASE + "vs"
        }
    });

    require(["vs/editor/editor.main"], function () {
        const editorContainer = document.getElementById("monacoEditor");
        const saved = loadSavedEditorSettings();

        window.codeEditor = monaco.editor.create(editorContainer, {
            value: "",
            language: "python",
            theme: saved.theme || "vs-dark",
            automaticLayout: true,
            fontSize: Number(saved.fontSize) || 14,
            minimap: {
                enabled: saved.minimap !== undefined ? Boolean(saved.minimap) : true
            },
            scrollBeyondLastLine: false,
            roundedSelection: false,
            tabSize: 4,
            insertSpaces: true,
            wordWrap: saved.wordWrap ? "on" : "off",
            suggestOnTriggerCharacters: true,
            quickSuggestions: true
        });

        const cursorEl = document.getElementById("cursorPosition");
        window.codeEditor.onDidChangeCursorPosition((event) => {
            if (cursorEl) {
                cursorEl.textContent = `Ln ${event.position.lineNumber}, Col ${event.position.column}`;
            }
        });

        resolve(window.codeEditor);
    }, function (error) {
        reject(error);
    });
});
