import { useState, useRef, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { Issue } from '../core/linter';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };
const api = acquireVsCodeApi();
type Finding = Issue & { line: number; column: number; snippet: string; selector?: string };
interface State {
    file: string;
    issues: Finding[];
    status: string;
    rendered?: boolean;
    revision: number;
}

const criteria: Record<string, string> = {
    '1.1.1': 'non-text-content',
    '1.2.1': 'audio-only-and-video-only-prerecorded',
    '1.2.2': 'captions-prerecorded',
    '1.3.1': 'info-and-relationships',
    '1.3.4': 'orientation',
    '1.3.5': 'identify-input-purpose',
    '1.4.1': 'use-of-color',
    '1.4.2': 'audio-control',
    '1.4.3': 'contrast-minimum',
    '1.4.4': 'resize-text',
    '1.4.6': 'contrast-enhanced',
    '1.4.12': 'text-spacing',
    '2.1.1': 'keyboard',
    '2.1.3': 'keyboard-no-exception',
    '2.2.1': 'timing-adjustable',
    '2.2.2': 'pause-stop-hide',
    '2.2.4': 'interruptions',
    '2.4.1': 'bypass-blocks',
    '2.4.2': 'page-titled',
    '2.4.4': 'link-purpose-in-context',
    '2.4.9': 'link-purpose-link-only',
    '2.5.3': 'label-in-name',
    '2.5.8': 'target-size-minimum',
    '3.1.1': 'language-of-page',
    '3.1.2': 'language-of-parts',
    '3.2.5': 'change-on-request',
    '3.3.2': 'labels-or-instructions',
    '4.1.1': 'parsing',
    '4.1.2': 'name-role-value',
};

function Report({ file, issues, status, revision, rendered }: State) {
    const [query, search] = useState('');
    const [level, filter] = useState('');
    const heading = useRef<HTMLHeadingElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const restore = useRef(false);
    useLayoutEffect(() => {
        function trackFocus() {
            restore.current = !!list.current?.contains(document.activeElement);
        }
        document.addEventListener('focusin', trackFocus);
        return () => document.removeEventListener('focusin', trackFocus);
    }, []);
    useLayoutEffect(() => {
        if (restore.current && document.activeElement === document.body) {
            heading.current?.focus();
        }
    }, [revision]);
    const matches = issues.filter(
        (i) =>
            (!level || i.severity === level) &&
            [i.message, i.code, i.snippet, i.selector, i.detail, ...i.criteria]
                .join(' ')
                .toLowerCase()
                .includes(query.toLowerCase()),
    );
    return (
        <>
            <header>AccessPilot · {rendered ? 'Rendered page' : 'Source file'}</header>
            <h1 ref={heading} tabIndex={-1}>
                {file}
            </h1>
            <div role="status" aria-live="polite" aria-atomic="true">
                {status ||
                    (issues.length
                        ? `${matches.length} of ${issues.length} findings${query ? ' matching ' + query : ''}`
                        : rendered
                          ? 'No violations detected in the rendered page.'
                          : 'No issues detected by static checks.')}
            </div>
            <nav aria-label="Filters">
                <input
                    type="search"
                    aria-label="Filter findings"
                    placeholder="Search rules, elements or WCAG"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                />
                <select aria-label="Severity" value={level} onChange={(e) => filter(e.target.value)}>
                    <option value="">All severities</option>
                    <option value="error">Errors</option>
                    <option value="warning">Warnings</option>
                    <option value="info">Info</option>
                </select>
                {(query || level) && (
                    <button
                        onClick={() => {
                            search('');
                            filter('');
                            document.querySelector<HTMLInputElement>('input[type=search]')?.focus();
                        }}
                    >
                        Clear filters
                    </button>
                )}
            </nav>
            <div ref={list}>
                {['error', 'warning', 'info'].map((severity) => {
                    const group = matches.filter((i) => i.severity === severity);
                    return (
                        group.length > 0 && (
                            <section key={severity}>
                                <h2>
                                    {severity} · {group.length}
                                </h2>
                                {Array.from(new Set(group.map((i) => i.code))).map((code) => {
                                    const nodes = group.filter((i) => i.code === code);
                                    const rule = nodes[0];
                                    return (
                                        <details key={code}>
                                            <summary>
                                                {rule.message} ({nodes.length})
                                            </summary>
                                            <p>
                                                <a href={rule.help}>{code}</a>{' '}
                                                {rule.criteria.map((tag) => {
                                                    const criterion = tag.slice(4).split('');
                                                    const id = [
                                                        criterion[0],
                                                        criterion[1],
                                                        criterion.slice(2).join(''),
                                                    ].join('.');
                                                    return (
                                                        <a
                                                            key={tag}
                                                            href={
                                                                'https://www.w3.org/TR/WCAG22/#' +
                                                                criteria[id]
                                                            }
                                                        >
                                                            {' '}
                                                            WCAG {id}
                                                        </a>
                                                    );
                                                })}
                                            </p>
                                            {nodes.map((issue) => {
                                                const index = issues.indexOf(issue);
                                                const send = (command: string) =>
                                                    api.postMessage({ command, index, revision });
                                                return (
                                                    <article key={index}>
                                                        {issue.selector && (
                                                            <p>
                                                                Selector <code>{issue.selector}</code>
                                                            </p>
                                                        )}
                                                        <code>{issue.snippet}</code>
                                                        <pre>{issue.detail}</pre>
                                                        {!rendered && (
                                                            <nav
                                                                aria-label={
                                                                    'Finding actions on line ' + issue.line
                                                                }
                                                            >
                                                                <button onClick={() => send('jump')}>
                                                                    Line {issue.line}:{issue.column}
                                                                </button>
                                                                <button
                                                                    aria-label={`Quick fix for ${code} at line ${issue.line}, column ${issue.column}`}
                                                                    onClick={() => send('fix')}
                                                                >
                                                                    Quick fix
                                                                </button>
                                                                <button
                                                                    aria-label={'Ignore rule ' + code}
                                                                    onClick={() => send('ignore')}
                                                                >
                                                                    Ignore rule
                                                                </button>
                                                            </nav>
                                                        )}
                                                    </article>
                                                );
                                            })}
                                        </details>
                                    );
                                })}
                            </section>
                        )
                    );
                })}
            </div>
        </>
    );
}
const root = createRoot(document.getElementById('root')!);
window.addEventListener('message', ({ data }) => {
    if (data) {
        root.render(<Report key={data.file} {...data} />);
    }
});
api.postMessage({ command: 'ready' });
