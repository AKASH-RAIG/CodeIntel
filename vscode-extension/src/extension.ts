import * as vscode from 'vscode';

type QuickFix = {
    title: string;
    line: number;
    start_col: number;
    end_col: number;
    replacement: string;
};

type Finding = {
    rule_id: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    line: number;
    column: number;
    suggestion: string;
    fix?: QuickFix;
};

type Analysis = {
    filename: string;
    risk_score: number;
    risk_source: string;
    summary: string;
    findings: Finding[];
    metrics: Record<string, number>;
    optimization_suggestions: { title: string; detail: string; line: number }[];
};

const SUPPORTED_LANGUAGES = new Set(['python', 'javascript', 'typescript', 'java', 'c', 'cpp']);

export function activate(context: vscode.ExtensionContext) {
    const diagnostics = vscode.languages.createDiagnosticCollection('codemind');
    const output = vscode.window.createOutputChannel('CodeMind AI');
    const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
    statusBar.command = 'codemind.analyzeCurrentFile';
    statusBar.text = '$(shield) CodeMind AI';
    statusBar.tooltip = 'Click to analyze the active file with CodeMind AI';
    statusBar.show();

    const fixesByUri = new Map<string, Finding[]>();
    context.subscriptions.push(diagnostics, output, statusBar);

    const codeActionProvider = vscode.languages.registerCodeActionsProvider(
        ['python', 'javascript', 'typescript', 'java', 'c', 'cpp'],
        {
            provideCodeActions(document, range) {
                const findings = fixesByUri.get(document.uri.toString()) || [];
                const actions: vscode.CodeAction[] = [];
                for (const f of findings) {
                    if (!f.fix) continue;
                    const fixLine = Math.max(0, (f.fix.line || f.line) - 1);
                    if (fixLine < range.start.line || fixLine > range.end.line) continue;
                    const action = new vscode.CodeAction(`CodeMind AI: ${f.fix.title}`, vscode.CodeActionKind.QuickFix);
                    const edit = new vscode.WorkspaceEdit();
                    const editRange = new vscode.Range(fixLine, f.fix.start_col, fixLine, f.fix.end_col);
                    edit.replace(document.uri, editRange, f.fix.replacement);
                    action.edit = edit;
                    action.isPreferred = true;
                    actions.push(action);
                }
                return actions;
            }
        },
        { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }
    );
    context.subscriptions.push(codeActionProvider);

    const command = vscode.commands.registerCommand('codemind.analyzeCurrentFile', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('Open a supported source file before running CodeMind AI.');
            return;
        }
        const languageId = editor.document.languageId;
        if (!SUPPORTED_LANGUAGES.has(languageId)) {
            vscode.window.showWarningMessage(`Unsupported language '${languageId}'. Supported: Python, JS, TS, Java, C, C++.`);
            return;
        }

        const config = vscode.workspace.getConfiguration('codemind');
        const baseUrl = config.get<string>('backendUrl', 'http://127.0.0.1:8000');
        output.clear();
        output.show(true);
        output.appendLine(`Analyzing ${editor.document.fileName} (${languageId})...`);

        try {
            const response = await fetch(`${baseUrl}/analyze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    language: languageId,
                    filename: editor.document.fileName.split(/[\\/]/).pop() || 'untitled.py',
                    code: editor.document.getText()
                })
            });
            if (!response.ok) {
                throw new Error(`Backend returned HTTP ${response.status}: ${await response.text()}`);
            }
            const result = await response.json() as Analysis;
            const uri = editor.document.uri;
            const items: vscode.Diagnostic[] = result.findings.map(f => {
                const line = Math.max(0, Math.min(f.line - 1, editor.document.lineCount - 1));
                const col = Math.max(0, f.column);
                const range = new vscode.Range(line, col, line, Math.min(col + 1, editor.document.lineAt(line).text.length));
                const severity = f.severity === 'error'
                    ? vscode.DiagnosticSeverity.Error
                    : f.severity === 'warning'
                        ? vscode.DiagnosticSeverity.Warning
                        : vscode.DiagnosticSeverity.Information;
                const diagnostic = new vscode.Diagnostic(range, `${f.message}  (${f.rule_id})`, severity);
                diagnostic.source = 'CodeMind AI';
                diagnostic.code = f.rule_id;
                diagnostic.relatedInformation = [
                    new vscode.DiagnosticRelatedInformation(new vscode.Location(uri, range), `Suggestion: ${f.suggestion}`)
                ];
                return diagnostic;
            });
            diagnostics.set(uri, items);
            fixesByUri.set(uri.toString(), result.findings);
            statusBar.text = `$(shield) CodeMind Risk: ${result.risk_score}/100`;
            statusBar.tooltip = `${result.summary} (${result.risk_source}) — Click to re-analyze`;

            output.appendLine('');
            output.appendLine(`Risk score: ${result.risk_score}/100 (${result.risk_source})`);
            output.appendLine(result.summary);
            output.appendLine(`Metrics: ${JSON.stringify(result.metrics)}`);
            output.appendLine('');
            output.appendLine('Findings:');
            for (const f of result.findings) {
                output.appendLine(`[${f.severity.toUpperCase()}] Line ${f.line}: ${f.message}`);
                output.appendLine(`  Suggestion: ${f.suggestion}`);
            }
            output.appendLine('');
            output.appendLine('Optimization suggestions:');
            for (const item of result.optimization_suggestions) {
                output.appendLine(`- ${item.title}: ${item.detail}`);
            }
            vscode.window.showInformationMessage(`CodeMind AI: ${result.findings.length} finding(s), risk ${result.risk_score}/100.`);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            output.appendLine(`Analysis failed: ${message}`);
            vscode.window.showErrorMessage(`CodeMind AI could not analyze the file. Is the backend running? ${message}`);
        }
    });

    context.subscriptions.push(command);
}

export function deactivate() {}
