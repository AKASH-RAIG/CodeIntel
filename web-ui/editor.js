
const MONACO_VERSION = "0.52.2";

const MONACO_BASE =
    `https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/${MONACO_VERSION}/min/`;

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
                importScripts(
                    '${MONACO_BASE}vs/base/worker/workerMain.js'
                );
            `;

            return "data:text/javascript;charset=utf-8," +
                encodeURIComponent(workerCode);
        }
    };

    require.config({
        paths: {
            vs: MONACO_BASE + "vs"
        }
    });

    require(["vs/editor/editor.main"], function () {
        const editorContainer = document.getElementById("monacoEditor");

        const initialCode = `def divide(a, b):
    return a / b

print(divide(10, 0))`;

        window.codeEditor = monaco.editor.create(editorContainer, {
            value: initialCode,
            language: "python",
            theme: "vs-dark",
            automaticLayout: true,
            fontSize: 14,
            minimap: {
                enabled: true
            },
            scrollBeyondLastLine: false,
            roundedSelection: false,
            tabSize: 4,
            insertSpaces: true,
            wordWrap: "off",
            suggestOnTriggerCharacters: true,
            quickSuggestions: true
        });

        const languageSelect =
            document.getElementById("languageSelect");

        languageSelect.addEventListener("change", function () {
            const language = languageSelect.value;

            monaco.editor.setModelLanguage(
                window.codeEditor.getModel(),
                language
            );

            const extensionNames = {
                python: "main.py",
                java: "Main.java",
                cpp: "main.cpp",
                c: "main.c",
                javascript: "main.js",
                typescript: "main.ts"
            };

            document.querySelector(".tab").innerHTML =
                ` ${extensionNames[language]} <span>×</span>`;

            const statusLanguage =
                document.getElementById("currentLanguage");

            if (statusLanguage) {
                statusLanguage.textContent =
                    language.toUpperCase() + " · UTF-8";
            }
        });

        resolve(window.codeEditor);
    }, function (error) {
        reject(error);
    });
});
