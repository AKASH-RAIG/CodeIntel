import * as vscode from 'vscode';

type Finding = {
    rule_id: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    line: number;
    column: number;
    suggestion: string;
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

export function activate(context: vscode.ExtensionContext) {
    const diagnostics = vscode.languages.createDiagnosticCollection('codemind');
    const output = vscode.window.createOutputChannel('CodeMind AI');
    context.subscriptions.push(diagnostics, output);

    const command = vscode.commands.registerCommand('codemind.analyzeCurrentFile', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('Open a Python file before running CodeMind AI.');
            return;
        }
        if (editor.document.languageId !== 'python') {
            vscode.window.showWarningMessage('The current MVP supports Python files only.');
            return;
        }

        const config = vscode.workspace.getConfiguration('codemind');
        const baseUrl = config.get<string>('backendUrl', 'http://127.0.0.1:8000');
        output.clear();
        output.show(true);
        output.appendLine(`Analyzing ${editor.document.fileName}...`);

        try {
            const response = await fetch(`${baseUrl}/analyze`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    language: 'python',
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
