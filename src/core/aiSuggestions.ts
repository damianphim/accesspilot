import * as vscode from 'vscode';
import { TokenLimiter } from '../utils/tokenLimiter';
import OpenAI from 'openai';
import { SecretsManager } from '../utils/secretsManager';

export class AISuggestionProvider {
    private diagnosticCollection: vscode.DiagnosticCollection;
    private openai: OpenAI | undefined;

    constructor() {
        this.diagnosticCollection = vscode.languages.createDiagnosticCollection('accesspilot-ai');
        this.initializeOpenAI();
    }

    private async initializeOpenAI() {
    const apiKey = await SecretsManager.getApiKey();
    const useAI = vscode.workspace.getConfiguration('accesspilot').get('useAI');
    
    if (apiKey && useAI) {
        this.openai = new OpenAI({ apiKey });
    }
}

    public async provideSuggestions(document: vscode.TextDocument, range: vscode.Range): Promise<vscode.CodeAction[]> {
        console.log('AI Provider Status:', this.openai ? 'Using OpenAI' : 'Using Mock Suggestions');
        const text = document.getText(range);
        // Force mock suggestions for testing
        const suggestions = this.getMockSuggestions(text);
        return suggestions.map(suggestion => this.createCodeAction(suggestion, document, range));
    }   

    private async generateAccessibilitySuggestions(code: string): Promise<Suggestion[]> {
        if (!this.openai) {
            return this.getMockSuggestions(code);
        }

        try {
            const truncatedCode = TokenLimiter.truncateCode(code);
            const checkType = this.determineCheckType(truncatedCode);
            const prompt = this.createFocusedPrompt(truncatedCode, checkType);
            
            const completion = await this.openai.chat.completions.create({
                model: "gpt-5-nano",
                messages: [
                    {
                        role: "system",
                        content: "You are a focused accessibility checker. Respond only with specific WCAG violations and fixes."
                    },
                    {
                        role: "user",
                        content: prompt
                    }
                ],
                max_tokens: 250,
                temperature: 0.3
            });

            return this.parseSuggestions(completion.choices[0]?.message?.content || "");
        } catch (error) {
            console.error('AI suggestion error:', error);
            return this.getMockSuggestions(code);
        }
    }

    private determineCheckType(code: string): 'image' | 'form' | 'structure' | 'general' {
        if (code.includes('<img')) { return 'image'; }
        if (code.includes('<form') || code.includes('<input')) { return 'form'; }
        if (code.includes('<div') || code.includes('<nav')) { return 'structure'; }
        return 'general';
    }

    private createFocusedPrompt(code: string, type: 'image' | 'form' | 'structure' | 'general'): string {
        const prompts: Record<string, string> = {
            'image': 'Check only for image accessibility issues:',
            'form': 'Check only for form control accessibility issues:',
            'structure': 'Check only for semantic HTML structure issues:',
            'general': 'Check for critical WCAG violations:'
        };

        return `${prompts[type]}\n\n${code}`;
    }

    private createCodeAction(suggestion: Suggestion, document: vscode.TextDocument, range: vscode.Range): vscode.CodeAction {
        const actionTitle = [
            suggestion.title,
            '(AccessPilot)',
            `\n${suggestion.reason}`
        ].join(' ');

        const action = new vscode.CodeAction(
            actionTitle,
            vscode.CodeActionKind.QuickFix
        );

        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(document.uri, range, suggestion.replacement);
        action.isPreferred = true;

        return action;
    }

    private getMockSuggestions(code: string): Suggestion[] {
        const suggestions: Suggestion[] = [];

        // Check for common accessibility issues
        if (code.includes('<img')) {
            if (!code.includes('alt=')) {
                suggestions.push({
                    title: 'Add alt text to image',
                    replacement: code.replace(/<img([^>]*)>/g, '<img$1 alt="[Add meaningful description]">'),
                    reason: 'WCAG 1.1.1 (Level A) requires non-text content to have text alternatives'
                });
            }
        }

        // Check for potential color contrast issues in inline styles
        if (code.includes('style=') && (code.includes('color:') || code.includes('background-color:'))) {
            suggestions.push({
                title: 'Review color contrast',
                replacement: code,
                reason: 'WCAG 1.4.3 (Level AA) requires a contrast ratio of at least 4.5:1 for normal text'
            });
        }

        if (code.includes('<a ')) {
            if (!code.includes('aria-label=')) {
                suggestions.push({
                    title: 'Add aria-label to link',
                    replacement: code.replace(/<a([^>]*)>/g, '<a$1 aria-label="[Add descriptive text]">'),
                    reason: 'WCAG 2.4.4 (Level A) requires links to have accessible names'
                });
            }
        }

        // Check for tables without headers
        if (code.includes('<table') && !code.includes('<th')) {
            suggestions.push({
                title: 'Add table headers',
                replacement: code.replace(
                    /<tr>\s*(<td[^>]*>)/g,
                    '<tr>\n    <th$1'
                ),
                reason: 'WCAG 1.3.1 (Level A) requires data tables to have headers'
            });
        }

        // Check for forms without labels
        if (code.includes('<input')) {
            if (!/(<label[^>]*>.*?<\/label>|aria-label=|aria-labelledby=)/g.test(code)) {
                suggestions.push({
                    title: 'Add labels to form controls',
                    replacement: code.replace(
                        /<input([^>]*)(type="([^"]*)")([^>]*)>/g,
                        '<label for="$3-input">$3\n<input$1$2$4 id="$3-input"></label>'
                    ),
                    reason: 'WCAG 3.3.2 (Level A) requires form controls to have labels'
                });
            }
        }   

        // Check for non-semantic navigation
        if (code.includes('<div class="nav">')) {
            suggestions.push({
                title: 'Use semantic nav element',
                replacement: code.replace(
                    /<div class="nav">/g,
                    '<nav>'
                ).replace(
                    /<\/div>(?=\s*<\/div>\s*$)/,
                    '</nav>'
                ),
                reason: 'WCAG 1.3.1 (Level A) requires using semantic HTML elements for navigation'
            });
        }

        // Check for missing HTML lang attribute
        if (!code.includes('<html lang=')) {
            suggestions.push({
                title: 'Add language attribute to HTML tag',
                replacement: code.replace(
                    /<html>/,
                    '<html lang="en">'
                ),
                reason: 'WCAG 3.1.1 (Level A) requires the page language to be specified'
            });
        }

        // Check for heading hierarchy
        if (code.includes('<h1>') && code.includes('<h3>') && !code.includes('<h2>')) {
            suggestions.push({
                title: 'Fix heading hierarchy',
                replacement: code.replace(
                    /<h3>/g,
                    '<h2>'
                ).replace(
                    /<\/h3>/g,
                    '</h2>'
                ),
                reason: 'WCAG 1.3.1 (Level A) requires proper heading hierarchy'
            });
        }

        if (code.includes('<button')) {
            if (/<button[^>]*>\s*<\/button>/g.test(code)) {
                suggestions.push({
                    title: 'Add button label',
                    replacement: code.replace(/<button([^>]*)>\s*<\/button>/g, '<button$1>Add descriptive text</button>'),
                    reason: 'WCAG 4.1.2 (Level A) requires all user interface components to have accessible names'
                });
            }
        }

        if (code.includes('onclick=')) {
            suggestions.push({
                title: 'Add keyboard event handler',
                replacement: code.replace(/onclick=/g, 'onclick= onkeypress='),
                reason: 'WCAG 2.1.1 (Level A) requires all functionality to be available from a keyboard'
            });
        }

        return suggestions;
    }

    private parseSuggestions(aiResponse: string): Suggestion[] {
        try {
            const suggestions: Suggestion[] = [];
            const lines = aiResponse.split('\n');
            let currentSuggestion: Partial<Suggestion> = {};

            for (const line of lines) {
                if (line.startsWith('TITLE:')) {
                    if (currentSuggestion.title) {
                        if (currentSuggestion.title && currentSuggestion.replacement && currentSuggestion.reason) {
                            suggestions.push(currentSuggestion as Suggestion);
                        }
                        currentSuggestion = {};
                    }
                    currentSuggestion.title = line.replace('TITLE:', '').trim();
                } else if (line.startsWith('CODE:')) {
                    currentSuggestion.replacement = line.replace('CODE:', '').trim();
                } else if (line.startsWith('REASON:')) {
                    currentSuggestion.reason = line.replace('REASON:', '').trim();
                }
            }

            if (currentSuggestion.title && currentSuggestion.replacement && currentSuggestion.reason) {
                suggestions.push(currentSuggestion as Suggestion);
            }

            return suggestions;
        } catch (error) {
            console.error('Error parsing AI suggestions:', error);
            return [];
        }
    }

    public dispose() {
        this.diagnosticCollection.dispose();
    }
}

interface Suggestion {
    title: string;
    replacement: string;
    reason: string;
}