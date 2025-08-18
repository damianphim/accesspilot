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
            // Check HTML lang attribute
            if (text.includes('<html') && !text.includes('lang=')) {
                issues.push({
                    line: this.getLineNumber(text, text.indexOf('<html')),
                    column: this.getColumnNumber(text, text.indexOf('<html')),
                    length: '<html'.length,
                    message: 'HTML element must have a lang attribute',
                    severity: 'error',
                    code: 'a11y-html-lang'
                });
            }

            // Form controls without labels
            const inputRegex = /<input[^>]+>/g;
            let match;
            while ((match = inputRegex.exec(text)) !== null) {
                if (!text.includes(`<label for=`) && !match[0].includes('aria-label')) {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: 'Form controls must have associated labels',
                        severity: 'error',
                        code: 'a11y-form-label'
                    });
                }
            }

            // Heading hierarchy
            const headings: number[] = [];
            const headingRegex = /<h([1-6])[^>]*>/g;
            while ((match = headingRegex.exec(text)) !== null) {
                const level = parseInt(match[1]);
                if (headings.length > 0 && level - headings[headings.length - 1] > 1) {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: `Heading levels should not be skipped (h${headings[headings.length - 1]} to h${level})`,
                        severity: 'warning',
                        code: 'a11y-heading-order'
                    });
                }
                headings.push(level);
            }

            // Non-semantic HTML
            const divClassRegex = /<div class="(header|nav|footer|main)"[^>]*>/g;
            while ((match = divClassRegex.exec(text)) !== null) {
                issues.push({
                    line: this.getLineNumber(text, match.index),
                    column: this.getColumnNumber(text, match.index),
                    length: match[0].length,
                    message: `Use semantic <${match[1]}> element instead of div with class`,
                    severity: 'warning',
                    code: 'a11y-semantic-element'
                });
            }

            // List structure
            const liRegex = /<li[^>]*>/g;
            while ((match = liRegex.exec(text)) !== null) {
                const beforeLi = text.substring(0, match.index);
                if (!beforeLi.includes('<ul') && !beforeLi.includes('<ol')) {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: 'List items must be contained within <ul> or <ol>',
                        severity: 'error',
                        code: 'a11y-list-structure'
                    });
                }
            }

            // Table headers
            if (text.includes('<table') && !text.includes('<th')) {
                const tableIndex = text.indexOf('<table');
                issues.push({
                    line: this.getLineNumber(text, tableIndex),
                    column: this.getColumnNumber(text, tableIndex),
                    length: '<table'.length,
                    message: 'Tables must have header cells',
                    severity: 'error',
                    code: 'a11y-table-headers'
                });
            }

            // Empty or non-descriptive links
            const linkRegex = /<a[^>]*>([^<]*)<\/a>/g;
            while ((match = linkRegex.exec(text)) !== null) {
                if (match[1].trim() === 'Click here' || match[1].trim() === '') {
                    issues.push({
                        line: this.getLineNumber(text, match.index),
                        column: this.getColumnNumber(text, match.index),
                        length: match[0].length,
                        message: 'Links must have descriptive text',
                        severity: 'error',
                        code: 'a11y-link-text'
                    });
                }
            }

            // Check for missing alt attributes on images
            const imgRegex = /<img[^>]+>/g;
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

            // Check for empty buttons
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