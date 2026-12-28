import * as v from 'vscode';
import { Worker } from 'node:worker_threads';
import { join } from 'node:path';
import { suggest } from './core/aiSuggestions';
import type { Issue, Settings } from './core/linter';
import { Report } from './ui/accessibility';
import { SecretsManager } from './utils/secretsManager';

const languages = ['html', 'javascriptreact', 'typescriptreact'];
const severity = {
    error: v.DiagnosticSeverity.Error,
    warning: v.DiagnosticSeverity.Warning,
    info: v.DiagnosticSeverity.Information,
};
const config = (doc: v.TextDocument) => v.workspace.getConfiguration('accesspilot', doc.uri);
const range = (doc: v.TextDocument, issue: Issue) =>
    new v.Range(doc.positionAt(issue.start), doc.positionAt(issue.end));

export function activate(context: v.ExtensionContext) {
    SecretsManager.initialize(context);
    const diagnostics = v.languages.createDiagnosticCollection('accesspilot');
    const hints = v.window.createTextEditorDecorationType({ after: { margin: '0 0 0 1em' } });
    const results = new Map<v.TextDocument, Issue[]>();
    const timers = new Map<v.TextDocument, NodeJS.Timeout>();
    const running = new Map<v.TextDocument, Worker>();
    const report = new Report(context.extensionUri, (command, index) => {
        const doc = report.document;
        const issue = doc && results.get(doc)?.[index];
        if (doc && issue) {
            void act(doc, issue, command);
        }
    });

    function decorate(editor: v.TextEditor) {
        const doc = editor.document;
        const options = config(doc);
        const issues = options.get('inlineHints', true) ? results.get(doc) || [] : [];
        const lines = new Map<number, string[]>();
        for (const issue of issues) {
            const line = doc.positionAt(issue.start).line;
            const messages = lines.get(line) || [];
            messages.push(issue.message);
            lines.set(line, messages);
        }
        editor.setDecorations(
            hints,
            Array.from(lines, ([line, messages]) => ({
                range: doc.lineAt(line).range,
                renderOptions: {
                    after: {
                        color:
                            options.get<string>('hintStyle') === 'dark'
                                ? new v.ThemeColor('editor.foreground')
                                : new v.ThemeColor('editorCodeLens.foreground'),
                        contentText: messages[0] + (messages.length > 1 ? ` (+${messages.length - 1})` : ''),
                    },
                },
            })),
        );
    }

    function reset(doc: v.TextDocument) {
        clearTimeout(timers.get(doc));
        timers.delete(doc);
        const worker = running.get(doc);
        running.delete(doc);
        if (worker) {
            void worker.terminate();
        }
        results.delete(doc);
        diagnostics.delete(doc.uri);
        v.window.visibleTextEditors.filter((e) => e.document === doc).forEach(decorate);
    }

    function auditSettings(options: v.WorkspaceConfiguration) {
        const settings: Settings = {
            wcagLevel: options.get('wcagLevel', 'AA'),
            ignoredRules: options.get('ignoredRules', []),
            severityLevels: options.get('severityLevels', {}),
        };
        return settings;
    }

    const live = new Report(context.extensionUri, () => {});
    let activeBrowser: AbortController | undefined;
    async function rendered() {
        if (!v.workspace.isTrusted) {
            return v.window.showWarningMessage('Trust this workspace before running a browser audit.');
        }
        const { inspectPage, localPage } = require(
            join(context.extensionPath, 'dist', 'core', 'browser.js'),
        ) as typeof import('./core/browser');
        const input = await v.window.showInputBox({
            title: 'Audit rendered page',
            prompt: 'Open a local URL in a fresh Chrome profile. Page scripts run and may load external resources.',
            placeHolder: 'http://localhost:3000/',
            validateInput(value) {
                try {
                    localPage(value);
                } catch {
                    return 'Enter a localhost or loopback HTTP(S) URL.';
                }
            },
        });
        if (!input) {
            return;
        }
        activeBrowser?.abort();
        const controller = (activeBrowser = new AbortController());
        const options = v.workspace.getConfiguration('accesspilot', v.window.activeTextEditor?.document.uri);
        try {
            const issues = await v.window.withProgress(
                {
                    location: v.ProgressLocation.Notification,
                    title: 'AccessPilot · Auditing rendered page',
                    cancellable: true,
                },
                async (_, token) => {
                    const listener = token.onCancellationRequested(() => controller.abort());
                    const timeout = setTimeout(() => controller.abort(), 45000);
                    try {
                        return await inspectPage(
                            input,
                            options.get('browserPath', ''),
                            auditSettings(options),
                            controller.signal,
                        );
                    } finally {
                        clearTimeout(timeout);
                        listener.dispose();
                    }
                },
            );
            if (!controller.signal.aborted) {
                live.showRendered(localPage(input).origin + localPage(input).pathname, issues);
            }
        } catch (error) {
            if (activeBrowser === controller) {
                void v.window.showErrorMessage(
                    controller.signal.aborted
                        ? 'Browser audit stopped.'
                        : 'AccessPilot: ' +
                              String(error) +
                              ' Check accesspilot.browserPath and the local server.',
                );
            }
        } finally {
            if (activeBrowser === controller) {
                activeBrowser = undefined;
            }
        }
    }

    function scan(doc: v.TextDocument, manual = false) {
        reset(doc);
        report.update(doc, [], 'Auditing…');
        const options = config(doc);
        const settings = auditSettings(options);
        const worker = new Worker(join(context.extensionPath, 'dist', 'worker.js'));
        running.set(doc, worker);
        const timeout = setTimeout(() => finish({ error: 'Audit timed out.' }), 30000);
        function finish({ issues, error }: { issues?: Issue[]; error?: string }) {
            clearTimeout(timeout);
            if (running.get(doc) !== worker) {
                return;
            }
            running.delete(doc);
            void worker.terminate();
            if (!issues) {
                const message = 'AccessPilot: ' + error;
                report.update(doc, [], message);
                if (manual) {
                    void v.window.showErrorMessage(message);
                }
                return;
            }
            results.set(doc, issues);
            diagnostics.set(
                doc.uri,
                issues.map((issue) => {
                    const diagnostic = new v.Diagnostic(
                        range(doc, issue),
                        issue.message + '\n' + issue.detail,
                        severity[issue.severity],
                    );
                    diagnostic.source = 'AccessPilot';
                    diagnostic.code = { value: issue.code, target: v.Uri.parse(issue.help) };
                    return diagnostic;
                }),
            );
            v.window.visibleTextEditors.filter((e) => e.document === doc).forEach(decorate);
            report.update(
                doc,
                issues.map((issue) => {
                    const pos = doc.positionAt(issue.start);
                    return {
                        ...issue,
                        line: pos.line + 1,
                        column: pos.character + 1,
                        snippet: doc.getText(range(doc, issue)).slice(0, 300),
                    };
                }),
            );
            if (manual && report.document !== doc) {
                void v.window.showInformationMessage(`AccessPilot found ${issues.length} issues.`);
            }
        }
        worker.once('message', finish);
        worker.once('error', (error) => finish({ error: error.message }));
        worker.once('exit', () => finish({ error: 'Audit worker stopped.' }));
        worker.postMessage({
            text: doc.getText(),
            language: doc.languageId,
            settings: JSON.parse(JSON.stringify(settings)),
        });
    }

    function schedule(doc: v.TextDocument) {
        if (!languages.includes(doc.languageId)) {
            return;
        }
        reset(doc);
        report.update(doc, [], 'Waiting for edits…');
        timers.set(
            doc,
            setTimeout(() => scan(doc), 650),
        );
    }

    function current() {
        const doc = v.window.activeTextEditor?.document ?? report.document;
        if (doc && languages.includes(doc.languageId)) {
            return doc;
        }
        void v.window.showInformationMessage('Open an HTML, JSX or TSX file to run AccessPilot.');
    }

    async function act(doc: v.TextDocument, issue: Issue, command: string) {
        const valid = () => results.get(doc)?.includes(issue);
        const target = range(doc, issue);
        try {
            if (command === 'jump') {
                await v.window.showTextDocument(doc, { selection: target, viewColumn: v.ViewColumn.One });
                return;
            }
            if (command === 'ignore') {
                const answer = await v.window.showWarningMessage(
                    `Ignore all ${issue.code} findings in this workspace?`,
                    { modal: true },
                    'Ignore rule',
                );
                if (answer) {
                    const options = config(doc);
                    const ignored = options.get<string[]>('ignoredRules', []);
                    await options.update(
                        'ignoredRules',
                        Array.from(new Set([...ignored, issue.code])),
                        v.workspace.workspaceFolders
                            ? v.ConfigurationTarget.Workspace
                            : v.ConfigurationTarget.Global,
                    );
                }
                return;
            }
            if (command !== 'fix') {
                return;
            }
            const tag = doc.getText(target);
            const actions = ['Show guidance', 'Ignore rule'];
            if (issue.code === 'image-alt' && !/\salt\s*=/i.test(tag)) {
                actions.unshift('Mark image as decorative');
            }
            if (config(doc).get('useAI', false) && v.workspace.isTrusted) {
                actions.unshift('Ask OpenAI');
            }
            const choice = await v.window.showQuickPick(actions, { title: issue.message });
            if (!choice || !valid()) {
                return;
            }
            if (choice === 'Ignore rule') {
                await act(doc, issue, 'ignore');
                return;
            }
            if (choice === 'Show guidance') {
                await v.window
                    .showInformationMessage(issue.detail, { modal: true }, 'Open guidance')
                    .then((value) => {
                        if (value) {
                            void v.env.openExternal(v.Uri.parse(issue.help));
                        }
                    });
                return;
            }
            let replacement = tag.replace(/(\s*\/?\>)$/, ' alt=""$1');
            if (choice === 'Ask OpenAI') {
                const key = await SecretsManager.getApiKey();
                if (!key) {
                    await v.commands.executeCommand('accesspilot.setApiKey');
                    return;
                }
                const consent = await v.window.showInformationMessage(
                    'Send this tag and rule to OpenAI?',
                    { modal: true, detail: tag },
                    'Send',
                );
                if (!consent || !valid()) {
                    return;
                }
                const suggestion = await v.window.withProgress(
                    {
                        location: v.ProgressLocation.Notification,
                        title: 'AccessPilot · Requesting suggestion',
                    },
                    () => suggest(key, issue, tag, doc.languageId),
                );
                replacement = suggestion.replacement;
                const apply = replacement && replacement !== tag;
                const accepted = await v.window.showInformationMessage(
                    suggestion.reason,
                    { modal: true, detail: apply ? `Original\n${tag}\n\nSuggested\n${replacement}` : tag },
                    ...(apply ? ['Apply'] : []),
                );
                if (!accepted) {
                    return;
                }
            }
            if (!valid()) {
                return v.window.showWarningMessage('Document changed. Select the finding again.');
            }
            const edit = new v.WorkspaceEdit();
            edit.replace(doc.uri, target, replacement);
            if (!(await v.workspace.applyEdit(edit))) {
                throw new Error('Could not apply edit.');
            }
        } catch (error) {
            void v.window.showErrorMessage(`AccessPilot: ${error}`);
        }
    }

    async function pick(command: string) {
        const doc = current();
        if (!doc) {
            return;
        }
        const issues = results.get(doc);
        if (!issues?.length) {
            if (!issues) {
                scan(doc, true);
            }
            return v.window.showInformationMessage(
                issues ? 'No findings.' : 'Audit started. Select a finding when ready.',
            );
        }
        const line = v.window.activeTextEditor?.selection.active.line;
        const choices = issues
            .map((issue) => ({
                label: issue.message,
                description: `${issue.code} · Line ${doc.positionAt(issue.start).line + 1}`,
                issue,
                picked: doc.positionAt(issue.start).line === line,
            }))
            .sort((a, b) => Number(b.picked) - Number(a.picked));
        const selected = await v.window.showQuickPick(choices, { title: 'Choose a finding' });
        if (selected && results.get(doc) === issues) {
            await act(doc, selected.issue, command);
        }
    }

    function audit(show: boolean) {
        const doc = current();
        if (doc) {
            if (show) {
                report.show(doc);
            }
            scan(doc, true);
        }
    }
    const register = (id: string, callback: (...args: any[]) => unknown) =>
        v.commands.registerCommand('accesspilot.' + id, callback);
    context.subscriptions.push(
        {
            dispose: () => {
                activeBrowser?.abort();
                timers.forEach((timer) => clearTimeout(timer));
                running.forEach((worker) => {
                    void worker.terminate();
                });
                running.clear();
            },
        },
        diagnostics,
        hints,
        report,
        live,
        register('auditRenderedPage', rendered),
        register('auditCurrentFile', () => audit(true)),
        register('checkAccessibility', () => audit(false)),
        register('showAccessibilityReport', () => audit(true)),
        register('quickFix', (uri?: string, version?: number, offset?: number, code?: string) => {
            if (!uri) {
                return pick('fix');
            }
            const doc = v.workspace.textDocuments.find(
                (d) => d.uri.toString() === uri && d.version === version,
            );
            const issue = doc && results.get(doc)?.find((i) => i.start === offset && i.code === code);
            if (doc && issue) {
                return act(doc, issue, 'fix');
            }
            return v.window.showWarningMessage('Finding changed. Select a current finding.');
        }),
        register('reportFalsePositive', () => pick('ignore')),
        register('setApiKey', async () => {
            const key = await v.window.showInputBox({
                password: true,
                prompt: 'Enter OpenAI API key. Submit blank to remove the stored key.',
            });
            if (key === undefined) {
                return;
            }
            if (key.trim()) {
                await SecretsManager.setApiKey(key.trim());
            } else {
                await SecretsManager.deleteApiKey();
            }
            void v.window.showInformationMessage(key.trim() ? 'API key saved.' : 'API key removed.');
        }),
        v.languages.registerCodeActionsProvider(languages, {
            provideCodeActions(doc, selection) {
                return results
                    .get(doc)
                    ?.filter((i) => range(doc, i).intersection(selection))
                    .map((issue) => {
                        const action = new v.CodeAction(
                            'AccessPilot: ' + issue.message,
                            v.CodeActionKind.QuickFix,
                        );
                        action.command = {
                            command: 'accesspilot.quickFix',
                            title: action.title,
                            arguments: [doc.uri.toString(), doc.version, issue.start, issue.code],
                        };
                        return action;
                    });
            },
        }),
        v.workspace.onDidChangeTextDocument((e) => {
            if (e.contentChanges.length) {
                schedule(e.document);
            }
        }),
        v.workspace.onDidSaveTextDocument((doc) => {
            if (languages.includes(doc.languageId) && config(doc).get('checkOnSave', true)) {
                scan(doc);
            }
        }),
        v.workspace.onDidCloseTextDocument((doc) => {
            if (report.document === doc) {
                report.dispose();
            }
            reset(doc);
        }),
        v.window.onDidChangeVisibleTextEditors((editors) =>
            editors.forEach((editor) => {
                const doc = editor.document;
                if (results.has(doc)) {
                    decorate(editor);
                } else if (!running.has(doc) && !timers.has(doc)) {
                    schedule(doc);
                }
            }),
        ),
        v.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration('accesspilot')) {
                v.workspace.textDocuments.forEach(schedule);
            }
        }),
    );
    v.window.visibleTextEditors.forEach((editor) => schedule(editor.document));
}
