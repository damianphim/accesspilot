export type Severity = 'error' | 'warning' | 'info';
export interface Settings {
    wcagLevel: 'A' | 'AA' | 'AAA';
    ignoredRules: string[];
    severityLevels: Record<string, Severity>;
}
export interface Issue {
    start: number;
    end: number;
    code: string;
    message: string;
    detail: string;
    severity: Severity;
    help: string;
    criteria: string[];
}

const categories: Record<string, string> = {
    'image-alt': 'missingAlt',
    'heading-order': 'headingOrder',
    'color-contrast': 'colorContrast',
    'color-contrast-enhanced': 'colorContrast',
    label: 'ariaLabels',
    'button-name': 'ariaLabels',
    'link-name': 'ariaLabels',
    'select-name': 'ariaLabels',
    'semantic-element': 'semanticStructure',
};
const legacy: Record<string, string> = {
    'a11y-semantic-element': 'semantic-element',
    'a11y-img-alt': 'image-alt',
    'a11y-form-label': 'label',
    'a11y-html-lang': 'html-has-lang',
    'a11y-table-headers': 'table-headers',
    'a11y-link-text': 'link-name',
    'a11y-list-structure': 'listitem',
};

export function ruleTags(level: Settings['wcagLevel']) {
    const tags = ['wcag2a', 'wcag21a', 'wcag22a', 'best-practice'];
    if (level !== 'A') {
        tags.push('wcag2aa', 'wcag21aa', 'wcag22aa');
    }
    if (level === 'AAA') {
        tags.push('wcag2aaa', 'wcag21aaa', 'wcag22aaa');
    }
    return tags;
}

export function rulePreferences(settings: Settings) {
    const ignored = new Set(settings.ignoredRules.map((id) => legacy[id] || id.replace(/^a11y-/, '')));
    if (settings.ignoredRules.includes('a11y-link-text')) {
        ignored.add('link-text');
    }
    function severityFor(code: string, fallback: Severity) {
        const levels = settings.severityLevels;
        const override = levels[code] ?? levels[categories[code]];
        return ['error', 'warning', 'info'].includes(override) ? override : fallback;
    }
    return { ignored, severityFor };
}
