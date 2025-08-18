import * as vscode from 'vscode';
import { LintIssue } from '../core/linter';

export class AccessibilityUI {
    private statusBarItem: vscode.StatusBarItem;
    private issueCount: { errors: number; warnings: number } = { errors: 0, warnings: 0 };

    constructor() {
        this.statusBarItem = vscode.window.createStatusBarItem(
            vscode.StatusBarAlignment.Right,
            100
        );
        this.statusBarItem.command = 'accesspilot.showAccessibilityReport';
        this.updateStatusBar();
        this.statusBarItem.show();
    }

    public updateIssues(issues: LintIssue[]) {
        this.issueCount = issues.reduce(
            (count, issue) => {
                if (issue.severity === 'error') {count.errors++;}
                if (issue.severity === 'warning') {count.warnings++;}
                return count;
            },
            { errors: 0, warnings: 0 }
        );
        this.updateStatusBar();
    }

    private updateStatusBar() {
        const { errors, warnings } = this.issueCount;
        if (errors === 0 && warnings === 0) {
            this.statusBarItem.text = '$(check) A11Y';
            this.statusBarItem.tooltip = 'No accessibility issues found';
            this.statusBarItem.backgroundColor = undefined;
        } else {
            this.statusBarItem.text = `$(alert) A11Y: ${errors} $(error) ${warnings} $(warning)`;
            this.statusBarItem.tooltip = `${errors} error(s), ${warnings} warning(s)`;
            this.statusBarItem.backgroundColor = errors > 0 ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;
        }
    }

    public async showAccessibilityReport(issues: LintIssue[]) {
        const report = await vscode.workspace.openTextDocument({
            content: this.generateReport(issues),
            language: 'markdown'
        });
        await vscode.window.showTextDocument(report, { preview: true });
    }

    private generateReport(issues: LintIssue[]): string {
        return `# Accessibility Report
        
## Summary
- Total Issues: ${issues.length}
- Errors: ${this.issueCount.errors}
- Warnings: ${this.issueCount.warnings}

## Details
${issues.map(issue => `- ${issue.severity.toUpperCase()}: ${issue.message}
  - Line ${issue.line + 1}, Column ${issue.column + 1}
  - WCAG Reference: ${issue.code}
`).join('\n')}`;
    }

    public dispose() {
        this.statusBarItem.dispose();
    }
}