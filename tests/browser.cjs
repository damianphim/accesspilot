const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { launch } = require('puppeteer-core');
const { inspectPage, localPage } = require('../dist/core/browser.js');

const executablePath = process.env.ACCESSPILOT_CHROME;
const settings = { wcagLevel: 'AA', ignoredRules: [], severityLevels: { 'image-alt': 'info' } };

test('restrict top-level navigation to local development URLs', () => {
    for (const address of [
        'file:///etc/hosts',
        'https://example.org',
        'http://localhost.example.org',
        'http://a:b@localhost',
    ]) {
        assert.throws(() => localPage(address));
    }
    assert.equal(localPage('http://[::1]:3000').port, '3000');
});

test('rendered audit checks dynamically created content and loaded styles', async (t) => {
    const server = http.createServer((req, res) => {
        if (req.url === '/style.css') {
            res.writeHead(200, { 'Content-Type': 'text/css' });
            res.end('p {color:#eee;background:white}');
            return;
        }
        res.end(`<!doctype html><html lang="en"><title>Test</title><link rel="stylesheet" href="/style.css">
            <main><h1>Example</h1><p>Text with low contrast</p></main>
            <script>setTimeout(()=>document.querySelector("main").append(new Image()),100)</script></html>`);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const issues = await inspectPage(
        'http://127.0.0.1:' + server.address().port,
        executablePath,
        settings,
        new AbortController().signal,
    );
    assert.ok(
        issues.some((i) => i.code === 'image-alt' && i.severity === 'info' && i.selector.includes('img')),
        JSON.stringify(issues),
    );
    assert.ok(
        issues.some((i) => i.code === 'color-contrast'),
        JSON.stringify(issues),
    );
});

test('keyboard navigation, accessible names, live results and rendered page actions', async (t) => {
    const browser = await launch(executablePath ? { executablePath } : { channel: 'chrome' });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent('<main id="root"></main>');
    await page.evaluate(() => {
        window.messages = [];
        window.acquireVsCodeApi = () => ({ postMessage: (m) => window.messages.push(m) });
    });
    await page.addScriptTag({ path: 'dist/report.js' });
    const issue = {
        severity: 'error',
        message: 'Missing alt',
        code: 'image-alt',
        snippet: '<img>',
        line: 5,
        column: 4,
        detail: 'Describe the image',
        criteria: [],
        help: 'https://example.org',
    };
    const send = (data) => page.evaluate((data) => window.postMessage(data, '*'), data);
    const state = { file: 'page', issues: [issue], revision: 1 };
    await send(state);
    await page.waitForSelector('summary');
    const press = (key) => page.keyboard.press(key);
    await press('Tab');
    await page.keyboard.type('absent');
    await page.waitForFunction(() => document.querySelector('[role=status]').textContent.includes('0 of 1'));
    await press('Backspace');
    for (let i = 0; i < 5; i++) await press('Backspace');
    await page.waitForSelector('summary');
    await press('Tab');
    await press('Tab');
    await press('Enter');
    await page.waitForSelector('details[open]');
    await press('Tab');
    await press('Tab');
    await press('Enter');
    await page.waitForFunction(() => window.messages.some((m) => m.command === 'jump'));
    await press('Tab');
    const tree = await page.accessibility.snapshot({ interestingOnly: false });
    const nodes = Array.from(
        (function* walk(node) {
            yield node;
            for (const child of node.children || []) yield* walk(child);
        })(tree),
    );
    assert.ok(nodes.some((node) => node.role === 'status'));
    assert.ok(nodes.some((node) => node.focused && node.name.includes('Quick fix for image-alt')));
    await send({ ...state, revision: 2, issues: [], status: 'Auditing…' });
    await page.waitForSelector('h1:focus', { timeout: 2000 });
    await send({ ...state, revision: 3, rendered: true, issues: [{ ...issue, selector: 'main img' }] });
    await page.waitForSelector('article');
    assert.equal(await page.$$eval('article button', (buttons) => buttons.length), 0);
    assert.match(await page.$eval('article', (e) => e.textContent), /main img/);
});
