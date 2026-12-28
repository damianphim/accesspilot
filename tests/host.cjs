const v = require('vscode');
const assert = require('node:assert/strict');

exports.run = async () => {
    const document = await v.workspace.openTextDocument({
        language: 'html',
        content: '<img src="example.png"><button></button>',
    });
    const editor = await v.window.showTextDocument(document);
    await v.commands.executeCommand('accesspilot.auditCurrentFile');
    const findings = () => v.languages.getDiagnostics(document.uri).filter((d) => d.source === 'AccessPilot');
    for (let i = 0; i < 100 && !findings().length; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const image = findings().find((d) => d.code.value === 'image-alt');
    assert.ok(image, JSON.stringify(findings()));
    assert.equal(document.getText(image.range), '<img src="example.png">');
    const actions = await v.commands.executeCommand(
        'vscode.executeCodeActionProvider',
        document.uri,
        image.range,
    );
    assert.ok(actions.some((a) => a.command?.command === 'accesspilot.quickFix'));
    await editor.edit((edit) => edit.replace(image.range, '<img alt="" src="example.png">'));
    for (
        let i = 0;
        i < 100 && !findings().some((d) => d.code.value === 'button-name' && d.range.start.character === 30);
        i++
    ) {
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(findings().some((d) => d.code.value === 'button-name'));
    assert.ok(!findings().some((d) => d.code.value === 'image-alt'));
    await exerciseSuggestion(editor);
    console.log('AccessPilot host tests passed');
};

// Run the packaged command with real editor documents, workers, ranges and edits.
// Substitute the prompts, key store and transport to exercise consent without billing.
async function exerciseSuggestion(editor) {
    const fs = require('node:fs');
    const path = require('node:path');
    const extension = v.extensions.all.find((e) => e.packageJSON.name === 'accesspilot');
    const root = extension.extensionPath;
    const commands = new Map();
    const context = {
        extensionPath: root,
        extensionUri: v.Uri.file(root),
        subscriptions: [],
        secrets: { get: async () => 'test-key' },
    };
    const tag = '<button>';
    const fix = '<button aria-label="Dismiss">';
    const original = editor.document.getText();
    const offset = original.indexOf(tag);
    let sent = false;
    let preview = false;
    let accept = false;
    const api = {
        __proto__: v,

        commands: {
            __proto__: v.commands,
            registerCommand(id, callback) {
                commands.set(id, callback);
                return new v.Disposable(() => {});
            },
        },
        workspace: {
            __proto__: v.workspace,
            isTrusted: true,
            getConfiguration: () => ({
                get: (name, fallback) =>
                    name === 'useAI'
                        ? true
                        : name === 'browserPath'
                          ? process.env.ACCESSPILOT_CHROME
                          : fallback,
            }),
        },
        window: {
            __proto__: v.window,
            showQuickPick: async (items) => items.find((item) => item === 'Ask OpenAI'),
            showInformationMessage: async (message, options, button) => {
                if (button === 'Send') {
                    assert.equal(options.detail, tag);
                    sent = true;
                    return button;
                }
                if (button === 'Apply') {
                    assert.ok(options.detail.includes(tag) && options.detail.includes(fix));
                    preview = true;
                    return accept ? button : undefined;
                }
            },
            showWarningMessage: async () => {},
            showErrorMessage: (msg) => {
                throw new Error(msg);
            },
        },
    };
    const transport = async (url, options) => {
        assert.ok(sent);
        sent = false;
        assert.equal(JSON.parse(JSON.parse(options.body).messages[1].content).tag, tag);
        const content = JSON.stringify({ reason: 'Provide a name', replacement: fix });
        return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    };
    const source = fs.readFileSync(path.join(root, 'dist', 'extension.js'), 'utf8');
    const mod = { exports: {} };
    new Function('module', 'require', 'fetch', source)(
        mod,
        (id) => (id === 'vscode' ? api : require(id)),
        transport,
    );
    try {
        mod.exports.activate(context);
        commands.get('accesspilot.checkAccessibility')();
        const quickFix = commands.get('accesspilot.quickFix');
        const args = [editor.document.uri.toString(), editor.document.version, offset, 'button-name'];
        for (let i = 0; i < 100 && !preview; i++) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            await quickFix(...args);
        }
        assert.ok(preview);
        assert.equal(editor.document.getText(), original);
        accept = true;
        await quickFix(...args);
        assert.equal(editor.document.getText(), original.replace(tag, fix));
        console.log('Suggestion preview, cancel and apply passed');
        if (process.env.ACCESSPILOT_CHROME) {
            const server = require('node:http').createServer((req, res) =>
                res.end('<html lang="en"><title>Test</title><main><button></button></main>'),
            );
            await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
            let opened = false;
            api.window.showInputBox = async () => 'http://127.0.0.1:' + server.address().port;
            api.window.createWebviewPanel = (...args) => {
                opened = true;
                return v.window.createWebviewPanel(...args);
            };
            try {
                await commands.get('accesspilot.auditRenderedPage')();
                assert.ok(opened, 'Expected a rendered report');
                console.log('Rendered command passed');
            } finally {
                server.close();
            }
        }
    } finally {
        context.subscriptions.forEach((item) => item.dispose());
    }
}
