import { launch } from 'puppeteer-core';
import axe from 'axe-core';
import { rulePreferences, ruleTags, type Settings } from './rules';

export function localPage(input: string) {
    const url = new URL(input);
    if (
        !['http:', 'https:'].includes(url.protocol) ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        url.username ||
        url.password
    ) {
        throw new Error('Enter an HTTP or HTTPS localhost URL without credentials.');
    }
    return url;
}

export async function inspectPage(
    input: string,
    executablePath: string,
    settings: Settings,
    signal: AbortSignal,
) {
    const url = localPage(input);
    const browser = await launch({
        ...(executablePath ? { executablePath } : { channel: 'chrome' }),
        headless: true,
        timeout: 15000,
        signal,
    });
    try {
        const page = await browser.newPage();
        page.setDefaultTimeout(15000);
        await page.setViewport({ width: 1280, height: 900 });
        await page.setRequestInterception(true);
        page.on('request', (request) => {
            const externalNavigation =
                request.isNavigationRequest() &&
                request.frame() === page.mainFrame() &&
                new URL(request.url()).origin !== url.origin;
            void (externalNavigation ? request.abort() : request.continue()).catch(() => {});
        });
        page.on('dialog', (dialog) => {
            void dialog.dismiss();
        });
        const response = await page.goto(url.href, { waitUntil: 'load' });
        if (!response?.ok() || new URL(page.url()).origin !== url.origin) {
            throw new Error('Could not load the local page. Check its URL and development server.');
        }
        await page.waitForNetworkIdle({ idleTime: 600, timeout: 4000 }).catch(() => {});
        // Run in a separate JavaScript world so application globals cannot replace axe.
        const session = await page.createCDPSession();
        const { frameTree } = await session.send('Page.getFrameTree');
        const { executionContextId } = await session.send('Page.createIsolatedWorld', {
            frameId: frameTree.frame.id,
            worldName: 'AccessPilot',
        });
        const tags = ruleTags(settings.wcagLevel);
        const options = { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] };
        const { result, exceptionDetails } = await session.send('Runtime.evaluate', {
            contextId: executionContextId,
            expression:
                axe.source + '\n;axe.run(document,' + JSON.stringify(options) + ').then(r => r.violations)',
            awaitPromise: true,
            returnByValue: true,
            timeout: 15000,
        });
        if (exceptionDetails || !Array.isArray(result.value)) {
            throw new Error('Browser audit failed. Wait for the page to settle and try again.');
        }
        const violations = result.value as import('axe-core').Result[];
        const { ignored, severityFor } = rulePreferences(settings);
        return violations
            .filter((rule) => !ignored.has(rule.id))
            .flatMap((rule) => {
                const severity = severityFor(
                    rule.id,
                    rule.tags.includes('best-practice') ? 'warning' : 'error',
                );
                return rule.nodes.map((node) => ({
                    code: rule.id,
                    message: rule.help,
                    detail: node.failureSummary || rule.description,
                    criteria: rule.tags.filter((tag) => /^wcag\d{3,4}$/.test(tag)),
                    severity,
                    help: rule.helpUrl,
                    snippet: node.html.slice(0, 500),
                    selector: node.target.flat().join(' → '),
                }));
            });
    } finally {
        await browser.close();
    }
}
