import { JSDOM } from 'jsdom';
import axe from 'axe-core';
import { parse } from '@babel/parser';

import { rulePreferences, ruleTags, type Settings, type Issue, type Severity } from './rules';
export type { Settings, Issue, Severity } from './rules';

// Preserve UTF-16 offsets while isolating markup from imports, strings and comments.
function jsxMarkup(text: string, language: string) {
    const tree = parse(text, {
        sourceType: 'unambiguous',
        plugins: language === 'typescriptreact' ? ['jsx', 'typescript'] : ['jsx'],
    });
    const output = text.replace(/[^\r\n]/g, ' ').split('');
    const uncertain = new Set<number>();
    const components = new Set<number>();
    const omitted = new Set<number>();
    const closings = new Map<number, string>();
    function visit(node: any, inside = false) {
        if (!node || typeof node !== 'object') {
            return;
        }
        if (node.type === 'JSXElement' && !inside) {
            for (let i = node.start; i < node.end; i++) {
                output[i] = text[i];
            }
            inside = true;
        }
        if (inside && node.type === 'JSXOpeningElement') {
            const name = text.slice(node.name.start, node.name.end);
            const component = /^[A-Z]/.test(name) || name.includes('.');
            if (component) {
                components.add(node.start);
                // Avoid treating <Button> as the native HTML button.
                output[node.name.start] = 'x';
                if (node.name.end - node.name.start > 1) {
                    output[node.name.start + 1] = '-';
                }
            }
            for (const attr of node.attributes) {
                if (attr.type === 'JSXAttribute' && attr.value?.type === 'JSXExpressionContainer') {
                    const expr = attr.value.expression;
                    // React drops null and undefined attributes; retaining them as empty
                    // strings would incorrectly mark alt={null} as decorative.
                    if (
                        expr.type === 'NullLiteral' ||
                        (expr.type === 'Identifier' && expr.name === 'undefined')
                    ) {
                        omitted.add(attr.start);
                        output.fill(' ', attr.start, attr.end);
                    }
                }
                if (attr.type === 'JSXSpreadAttribute') {
                    uncertain.add(node.start);
                    output.fill(' ', attr.start, attr.end);
                }
            }
            if (
                node.selfClosing &&
                (component ||
                    !/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(name))
            ) {
                output[node.end - 2] = ' ';
                const tag = output.slice(node.name.start, node.name.end).join('');
                closings.set(node.end - 1, '</' + tag + '>');
            }
        }
        if (
            inside &&
            node.type === 'JSXClosingElement' &&
            /^[A-Z]|\./.test(text.slice(node.name.start, node.name.end))
        ) {
            output[node.name.start] = 'x';
            if (node.name.end - node.name.start > 1) {
                output[node.name.start + 1] = '-';
            }
        }
        if (node.type === 'JSXAttribute' && omitted.has(node.start)) {
            return;
        }
        if (inside && node.type === 'JSXExpressionContainer') {
            const value = node.expression;
            const replacement = ['JSXEmptyExpression', 'NullLiteral', 'BooleanLiteral'].includes(value.type)
                ? ''
                : value.type === 'StringLiteral'
                  ? '"' +
                    value.value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') +
                    '"'
                  : '"x"';
            output.fill(' ', node.start, node.end);
            output[node.start] = replacement;
            // Conditional branches can contain tags even when the condition is unknown.
            inside = false;
        }
        if (node.type === 'JSXIdentifier' && node.name === 'htmlFor') {
            output.splice(node.start, 7, ...'for    ');
        }
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) {
                child.forEach((item) => visit(item, inside));
            } else if (child && typeof child === 'object' && 'type' in child) {
                visit(child, inside);
            }
        }
    }
    visit(tree.program);
    const offsets: number[] = [];
    for (const [index, closing] of closings) {
        output[index] += closing;
    }
    for (let i = 0; i < output.length; i++) {
        for (let j = 0; j < output[i].length; j++) {
            offsets.push(i);
        }
    }
    return { html: output.join(''), offsets, uncertain, components };
}

export async function audit(text: string, language: string, settings: Settings) {
    const { html, offsets, uncertain, components } =
        language === 'html' ? { html: text, offsets: undefined } : jsxMarkup(text, language);
    const dom = new JSDOM(html, { includeNodeLocations: true, pretendToBeVisual: true });
    const doc = dom.window.document;
    const issues: Issue[] = [];
    const { ignored, severityFor } = rulePreferences(settings);
    function add(
        element: Element,
        code: string,
        message: string,
        detail: string,
        severity: Severity,
        help: string,
        criteria: string[],
    ) {
        const location = dom.nodeLocation(element) as {
            startTag?: { startOffset: number; endOffset: number };
        } | null;
        const tag = location?.startTag;
        if (!tag || ignored.has(code)) {
            return;
        }
        const start = offsets ? offsets[tag.startOffset] : tag.startOffset;
        if (components?.has(start)) {
            return;
        }
        if (
            uncertain?.has(start) &&
            [
                'image-alt',
                'button-name',
                'label',
                'select-name',
                'link-name',
                'input-image-alt',
                'aria-input-field-name',
            ].includes(code)
        ) {
            return;
        }
        issues.push({
            start,
            end: offsets ? offsets[tag.endOffset - 1] + 1 : tag.endOffset,
            code,
            message,
            detail,
            severity: severityFor(code, severity),
            help,
            criteria,
        });
    }
    try {
        const tags = ruleTags(settings.wcagLevel);
        const result = await axe.run(doc.documentElement, {
            runOnly: { type: 'tag', values: tags },
            elementRef: true,
            resultTypes: ['violations'],
            rules: { 'color-contrast': { enabled: false }, 'color-contrast-enhanced': { enabled: false } },
        });
        for (const rule of result.violations) {
            for (const node of rule.nodes) {
                if (!node.element) {
                    continue;
                }
                const severity = rule.tags.includes('best-practice') ? 'warning' : 'error';
                add(
                    node.element,
                    rule.id,
                    rule.help,
                    node.failureSummary || rule.description,
                    severity,
                    rule.helpUrl,
                    rule.tags.filter((tag) => /^wcag\d{3,4}$/.test(tag)),
                );
            }
        }
        for (const el of doc.querySelectorAll('div[class]')) {
            const name = Array.from(el.classList).find((c) =>
                ['header', 'nav', 'main', 'footer'].includes(c),
            );
            if (name && !el.hasAttribute('role')) {
                add(
                    el,
                    'semantic-element',
                    `Consider using <${name}>`,
                    'Use the native element if this section serves that purpose.',
                    'info',
                    'https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html',
                    ['wcag131'],
                );
            }
        }
        for (const table of doc.querySelectorAll('table')) {
            if (
                table.rows.length > 1 &&
                !table.querySelector('th,[role="columnheader"],[role="rowheader"]') &&
                !table.matches('[role="presentation"],[role="none"]')
            ) {
                add(
                    table,
                    'table-headers',
                    'Check the table headers',
                    'For tabular data, mark row or column headers with <th> and scope.',
                    'warning',
                    'https://www.w3.org/WAI/tutorials/tables/',
                    ['wcag131'],
                );
            }
        }
        for (const link of doc.querySelectorAll('a[href]')) {
            if (
                /^click here$/i.test(link.textContent?.trim() || '') &&
                !link.matches('[aria-label],[aria-labelledby]')
            ) {
                add(
                    link,
                    'link-text',
                    'Check the purpose of “Click here”',
                    'Make the destination clear from the link text and its context.',
                    'info',
                    'https://www.w3.org/WAI/WCAG22/Understanding/link-purpose-in-context.html',
                    ['wcag244'],
                );
            }
        }
        if (settings.wcagLevel !== 'A') {
            checkContrast(dom, settings.wcagLevel === 'AAA', add);
        }
        return issues.sort((a, b) => a.start - b.start);
    } finally {
        dom.window.close();
    }
}

// jsdom has no layout engine. Only compare explicit opaque foreground/background pairs.
function luminance(color: string) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color);
    if (!rgb) {
        return;
    }
    return rgb.slice(1).reduce((sum, value, i) => {
        const c = Number(value) / 255;
        return sum + [0.2126, 0.7152, 0.0722][i] * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
}

function checkContrast(
    dom: JSDOM,
    enhanced: boolean,
    add: (
        el: Element,
        code: string,
        message: string,
        detail: string,
        severity: Severity,
        help: string,
        criteria: string[],
    ) => void,
) {
    for (const el of dom.window.document.querySelectorAll('body *')) {
        if (!Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())) {
            continue;
        }
        const style = dom.window.getComputedStyle(el);
        const a = luminance(style.color);
        const b = luminance(style.backgroundColor);
        if (
            a === undefined ||
            b === undefined ||
            (style.backgroundImage && style.backgroundImage !== 'none')
        ) {
            continue;
        }
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const large =
            style.fontSize.endsWith('px') &&
            parseFloat(style.fontSize) >=
                (style.fontWeight === 'bold' || Number(style.fontWeight) >= 700 ? 18.67 : 24);
        const minimum = enhanced ? (large ? 4.5 : 7) : large ? 3 : 4.5;
        if (ratio < minimum) {
            add(
                el,
                enhanced ? 'color-contrast-enhanced' : 'color-contrast',
                'Low text contrast',
                `Estimated ${ratio.toFixed(2)}:1. Aim for at least ${minimum}:1 and verify in a browser.`,
                'warning',
                'https://www.w3.org/WAI/WCAG22/Understanding/contrast-' +
                    (enhanced ? 'enhanced' : 'minimum') +
                    '.html',
                [enhanced ? 'wcag146' : 'wcag143'],
            );
        }
    }
}
