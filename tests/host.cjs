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
    console.log('AccessPilot host tests passed');
};
