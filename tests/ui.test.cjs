const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const { buildSync } = require('esbuild');

test('report groups, filters and navigates without executing markup', async (t) => {
    const dom = new JSDOM('<main id="root"></main>', { runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    const messages = [];
    const window = dom.window;
    window.acquireVsCodeApi = () => ({ postMessage: (m) => messages.push(m) });
    window.eval(readFileSync('dist/report.js', 'utf8'));
    assert.equal(messages[0].command, 'ready');
    const issue = {
        severity: 'error',
        message: 'Image needs text',
        code: 'image-alt',
        line: 3,
        column: 2,
        criteria: ['wcag111'],
        snippet: '<img src="a">',
        help: 'https://example.org',
        detail: 'Missing alt',
    };
    window.dispatchEvent(
        new window.MessageEvent('message', {
            data: {
                file: '<b>test</b>',
                revision: 7,
                issues: [
                    issue,
                    { ...issue, line: 7 },
                    { ...issue, severity: 'warning', code: 'heading-order', criteria: [] },
                ],
            },
        }),
    );
    const doc = window.document;
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    assert.equal(doc.querySelector('h1').textContent, '<b>test</b>');
    assert.equal(doc.querySelectorAll('img').length, 0);
    assert.equal(doc.querySelectorAll('details').length, 2);
    assert.match(doc.querySelector('summary').textContent, /\(2\)/);
    assert.ok(doc.querySelector('a[href$="#non-text-content"]'));
    doc.querySelector('button').click();
    assert.equal(messages[1].command, 'jump');
    assert.equal(messages[1].revision, 7);
    const select = doc.querySelector('select');
    select.value = 'warning';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 20));
    assert.equal(doc.querySelectorAll('details').length, 1);
});

test('AI suggestion request is scoped to one element and handles service failures', async (t) => {
    const bundle = buildSync({
        entryPoints: ['src/core/aiSuggestions.ts'],
        platform: 'node',
        bundle: true,
        write: false,
    });
    const exports = {};
    new Function('module', bundle.outputFiles[0].text)({
        set exports(value) {
            Object.assign(exports, value);
        },
    });
    const issue = { message: 'Missing name', code: 'button-name', detail: 'private context' };
    const tag = '<button>';
    const response = { reason: 'Name the action', replacement: '<button aria-label="Close">' };
    t.mock.method(global, 'fetch', async (url, options) => {
        const request = JSON.parse(options.body);
        assert.equal(JSON.parse(request.messages[1].content).tag, tag);
        assert.ok(!options.body.includes('private context'));
        return {
            ok: true,
            json: async () => ({ choices: [{ message: { content: JSON.stringify(response) } }] }),
        };
    });
    assert.deepEqual(await exports.suggest('fake', issue, tag, 'html'), response);
    fetch.mock.mockImplementation(async () => ({ ok: false, status: 401 }));
    await assert.rejects(exports.suggest('fake', issue, tag, 'html'), /401/);
});
