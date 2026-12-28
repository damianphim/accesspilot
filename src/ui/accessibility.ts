import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import type { Issue } from '../core/linter';

export class Report {
    private panel?: vscode.WebviewPanel;
    private revision = 0;
    private state?: { file: string; issues: unknown[]; rendered?: boolean; revision: number; status: string };
    document?: vscode.TextDocument;

    constructor(
        private root: vscode.Uri,
        private action: (command: string, index: number) => void,
    ) {}

    showRendered(file: string, issues: Awaited<ReturnType<typeof import('../core/browser').inspectPage>>) {
        this.state = { file, issues, rendered: true, status: '', revision: ++this.revision };
        this.open();
        void this.panel?.webview.postMessage(this.state);
    }

    show(document: vscode.TextDocument) {
        this.document = document;
        this.open();
    }

    private open() {
        if (this.panel) {
            this.panel.reveal(vscode.ViewColumn.Beside, true);
            return;
        }
        const dist = vscode.Uri.joinPath(this.root, 'dist');
        const panel = (this.panel = vscode.window.createWebviewPanel(
            'accesspilot',
            this.state?.rendered ? 'Rendered Accessibility Report' : 'Accessibility Report',
            { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
            { enableScripts: true, localResourceRoots: [dist] },
        ));
        panel.onDidDispose(() => {
            this.panel = undefined;
            this.document = undefined;
            this.state = undefined;
        });
        const view = panel.webview;
        view.onDidReceiveMessage((message) => {
            if (message.command === 'ready') {
                return view.postMessage(this.state);
            }
            if (
                message.revision === this.revision &&
                Number.isInteger(message.index) &&
                this.state?.issues[message.index]
            ) {
                this.action(message.command, message.index);
            }
        });
        const nonce = randomBytes(18).toString('hex');
        const script = view.asWebviewUri(vscode.Uri.joinPath(dist, 'report.js'));
        view.html = `<!doctype html><html lang="en"><head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'">
        <title>AccessPilot report</title><style nonce="${nonce}">
        body{max-width:850px;margin:auto;padding:1.5rem;line-height:1.55;overflow-wrap:anywhere}
        header{color:var(--vscode-textLink-foreground);font-weight:600}
        h1{font-size:1.45rem;margin:.4rem 0}h2{font-size:1.1rem;text-transform:capitalize}
        input,select,button{font:inherit;padding:.4rem .7rem;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-panel-border)}
        nav{display:flex;gap:.6rem;flex-wrap:wrap;margin:1rem 0}input{flex:1;min-width:8rem}
        button{cursor:pointer;background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
        button:hover{background:var(--vscode-button-hoverBackground)}
        details{border-top:1px solid var(--vscode-panel-border);padding:.8rem 0}
        summary{cursor:pointer;font-weight:600}pre{white-space:pre-wrap}
        code{color:var(--vscode-textLink-foreground)}
        :focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}
        </style></head><body><main id="root"></main><script nonce="${nonce}" src="${script}"></script></body></html>`;
    }

    update(document: vscode.TextDocument, issues: Issue[], status = '') {
        if (this.document !== document) {
            return;
        }
        this.state = {
            file: vscode.workspace.asRelativePath(document.uri),
            issues,
            status,
            revision: ++this.revision,
        };
        void this.panel?.webview.postMessage(this.state);
    }

    dispose() {
        this.panel?.dispose();
    }
}
