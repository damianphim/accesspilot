const test = require('node:test');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const { readFileSync } = require('node:fs');
const { once } = require('node:events');

async function audit(t, text, settings = {}, language = 'html') {
    const worker = new Worker(require.resolve('../dist/worker.js'));
    t.after(() => worker.terminate());
    worker.postMessage({
        text,
        language,
        settings: { wcagLevel: 'AA', ignoredRules: [], severityLevels: {}, ...settings },
    });
    const [result] = await once(worker, 'message');
    assert.ifError(result.error);
    return result.issues;
}

test('fixture returns element-specific WCAG findings with exact ranges', async (t) => {
    const text = readFileSync('test-files/test-accessibility.html', 'utf8');
    const issues = await audit(t, text);
    const images = issues.filter((i) => i.code === 'image-alt');
    assert.deepEqual(
        images.map((i) => text.slice(i.start, i.end)),
        ['<img src="logo.png">', '<img src="icon.png">', '<img src="icon.png">'],
    );
    assert.deepEqual(images[0].criteria, ['wcag111']);
    for (const id of [
        'heading-order',
        'color-contrast',
        'table-headers',
        'link-text',
        'select-name',
        'button-name',
        'listitem',
        'html-has-lang',
        'link-name',
    ]) {
        assert.ok(
            issues.some((i) => i.code === id),
            id,
        );
    }
});

test('per-rule severity, legacy ignores, level and script isolation', async (t) => {
    const html =
        '<script>document.body.remove()</script><img src="x"><button></button><p style="color:#777;background-color:#666">Hello</p>';
    const issues = await audit(t, html, {
        wcagLevel: 'A',
        ignoredRules: ['a11y-button-name'],
        severityLevels: { missingAlt: 'info' },
    });
    assert.equal(issues.find((i) => i.code === 'image-alt').severity, 'info');
    assert.ok(!issues.some((i) => ['button-name', 'color-contrast'].includes(i.code)));
});

test('TSX handles expressions, self-closing tags and UTF-16 offsets', async (t) => {
    const text =
        'const s = "<img>";\r\nconst Card = () => <div>🍎<button /><img src={url} /><img src="b" alt={desc}/></div>';
    const issues = await audit(t, text, {}, 'typescriptreact');
    assert.deepEqual(
        issues
            .filter((i) => ['image-alt', 'button-name'].includes(i.code))
            .map((i) => text.slice(i.start, i.end)),
        ['<button />', '<img src={url} />'],
    );
});

test('valid page has no violations', async (t) => {
    assert.deepEqual(
        await audit(
            t,
            '<!doctype html><html lang="en"><head><title>Page</title></head><body><main><h1>News</h1><img alt="" src="a"></main></body></html>',
        ),
        [],
    );
});

test('nested JSX branches keep native findings and skip unknown component and spread props', async (t) => {
    const source = `const Card = () => <Panel>
      <Button /><Img /><UI.Icon />
      <img {...props} /><button {...actions} />
      {ok ? <img src="a" /> : <button />}
      {ready && <input type="text" />}
      <button>{null}</button>
    </Panel>`;
    const issues = await audit(t, source, {}, 'javascriptreact');
    assert.deepEqual(
        issues
            .filter((i) => ['image-alt', 'button-name', 'label'].includes(i.code))
            .map((i) => source.slice(i.start, i.end)),
        ['<img src="a" />', '<button />', '<input type="text" />', '<button>'],
    );
});

test('null props are absent, decorative alt is kept, and attribute strings cannot create tags', async (t) => {
    const source = `const view = <div>
        <img alt={null} />
        <img alt={undefined} />
        <img alt={''} />
        <img alt={'a "word" <button>'} />
        <button aria-label={null}/>
    </div>`;
    const issues = await audit(t, source, {}, 'typescriptreact');
    assert.deepEqual(
        issues
            .filter((i) => ['image-alt', 'button-name'].includes(i.code))
            .map((i) => source.slice(i.start, i.end)),
        ['<img alt={null} />', '<img alt={undefined} />', '<button aria-label={null}/>'],
    );
});
