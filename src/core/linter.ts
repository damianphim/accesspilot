import * as vscode from 'vscode';

export class AccessibilityLinter {
    private diagnosticCollection: vscode.DiagnosticCollection;

    constructor() {
        this.diagnosticCollection = vscode.languages.createDiagnosticCollection('accesspilot');
    }

    public async lint(document: vscode.TextDocument): Promise<LintIssue[]> {
        const text = document.getText();
        const issues = this.findAccessibilityIssues(text, document.languageId);
        
        const diagnostics: vscode.Diagnostic[] = issues.map(issue => {
            const range = new vscode.Range(
                issue.line, 
                issue.column, 
                issue.line, 
                issue.column + issue.length
            );
            
            const diagnostic = new vscode.Diagnostic(
                range,
                issue.message,
                this.getSeverity(issue.severity)
            );
            
            diagnostic.code = issue.code;
            diagnostic.source = 'AccessPilot';
            
            return diagnostic;
        });

        this.diagnosticCollection.set(document.uri, diagnostics);
        return issues;
    }

    private findAccessibilityIssues(text: string, languageId: string): LintIssue[] {
        const issues: LintIssue[] = [];

        if (languageId === 'html' || languageId.includes('react')) {
            // Check for missing alt attributes on images
            const imgRegex = /<img[^>]+>/g;
            let match;
            while ((match = imgRegex.exec(text)) !== null) {
                if (!match[0].includes('alt=')) {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: 'Image elements must have an alt attribute',
                        severity: 'error',
                        code: 'a11y-img-alt'
                    });
                }
            }

            // Check for buttons without accessible names
            const buttonRegex = /<button[^>]*>(.*?)<\/button>/g;
            while ((match = buttonRegex.exec(text)) !== null) {
                if (!match[1].trim() && !match[0].includes('aria-label')) {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: 'Buttons must have accessible names',
                        severity: 'error',
                        code: 'a11y-button-name'
                    });
                }
            }
        }

        return issues;
    }

    private getSeverity(severity: string): vscode.DiagnosticSeverity {
        switch (severity) {
            case 'error':
                return vscode.DiagnosticSeverity.Error;
            case 'warning':
                return vscode.DiagnosticSeverity.Warning;
            default:
                return vscode.DiagnosticSeverity.Information;
        }
    }

    private getLineNumber(text: string, index: number): number {
        return text.substring(0, index).split('\n').length - 1;
    }

    private getColumnNumber(text: string, index: number): number {
        const lines = text.substring(0, index).split('\n');
        return index - text.lastIndexOf('\n', index) - 1;
    }

    public dispose() {
        this.diagnosticCollection.clear();
        this.diagnosticCollection.dispose();
    }
}

export interface LintIssue {
    line: number;
    column: number;
    length: number;
    message: string;
    severity: 'error' | 'warning' | 'info';
    code: string;
}