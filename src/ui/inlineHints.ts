import * as vscode from 'vscode';
import { LintIssue } from '../core/linter'; // Add this interface export in linter.ts

export class InlineHintsProvider {
    private readonly decorationType: vscode.TextEditorDecorationType;

    constructor() {
        this.decorationType = vscode.window.createTextEditorDecorationType({
            after: {
                margin: '0 0 0 1em',
                color: new vscode.ThemeColor('editorCodeLens.foreground')
            }
        });
    }

    public updateHints(editor: vscode.TextEditor, issues: LintIssue[]) {
        const decorations = issues.map(issue => ({
            range: new vscode.Range(
                issue.line,
                issue.column,
                issue.line,
                issue.column + issue.length
            ),
            renderOptions: {
                after: {
                    contentText: `⚠️ ${issue.message}`,
                }
            }
        }));

        editor.setDecorations(this.decorationType, decorations);
    }

    public clearHints(editor: vscode.TextEditor) {
        editor.setDecorations(this.decorationType, []);
    }

    public dispose() {
        this.decorationType.dispose();
    }
}