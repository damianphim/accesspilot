import * as vscode from 'vscode';
import { AccessibilityLinter } from './core/linter';
import { AISuggestionProvider } from './core/aiSuggestions';
import { SecretsManager } from './utils/secretsManager';
import { InlineHintsProvider } from './ui/inlineHints';
import { AccessibilityUI } from './ui/accessibility';
import { ConfigManager } from './utils/config';

export function activate(context: vscode.ExtensionContext) {
    console.log('AccessPilot extension is now active!');
    // Initialize core services first
    SecretsManager.initialize(context);
    
    // Create component instances
    const linter = new AccessibilityLinter();
    const aiProvider = new AISuggestionProvider();
    const hintsProvider = new InlineHintsProvider();
    const ui = new AccessibilityUI();

    // Register accessibility report command
    context.subscriptions.push(
        vscode.commands.registerCommand('accesspilot.showAccessibilityReport', () => {
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                linter.lint(editor.document).then(issues => {
                    ui.showAccessibilityReport(issues);
                });
            }
        })
    );

    // Register API key management command
    context.subscriptions.push(
        vscode.commands.registerCommand('accesspilot.setApiKey', async () => {
            const key = await vscode.window.showInputBox({
                prompt: 'Enter your OpenAI API key',
                password: true
            });
            
            if (key) {
                await SecretsManager.setApiKey(key);
                vscode.window.showInformationMessage('API key saved successfully');
            }
        })
    );

    // Register document change handlers
    context.subscriptions.push(
        vscode.workspace.onDidChangeTextDocument(async event => {
            if (isEnabledForDocument(event.document)) {
                const issues = await linter.lint(event.document);
                const editor = vscode.window.activeTextEditor;
                
                if (editor && editor.document === event.document) {
                    if (ConfigManager.get<boolean>('inlineHints', true)) {
                        hintsProvider.updateHints(editor, issues);
                    }
                    ui.updateIssues(issues);
                }
            }
        }),

        vscode.window.onDidChangeActiveTextEditor(async editor => {
            if (editor) {
                if (isEnabledForDocument(editor.document)) {
                    const issues = await linter.lint(editor.document);
                    if (ConfigManager.get<boolean>('inlineHints', true)) {
                        hintsProvider.updateHints(editor, issues);
                    }
                    ui.updateIssues(issues);
                } else {
                    hintsProvider.clearHints(editor);
                    ui.updateIssues([]);
                }
            }
        }),

        vscode.workspace.onDidOpenTextDocument(document => {
            if (isEnabledForDocument(document)) {
                linter.lint(document);
            }
        })
    );

    // Register AI suggestions if enabled
    if (ConfigManager.get<boolean>('useAI', false)) {
        context.subscriptions.push(
            vscode.languages.registerCodeActionsProvider(
                [
                    { scheme: 'file', language: 'html' },
                    { scheme: 'file', language: 'typescript' },
                    { scheme: 'file', language: 'javascript' },
                    { scheme: 'file', language: 'typescriptreact' },
                    { scheme: 'file', language: 'javascriptreact' }
                ],
                {
                    provideCodeActions: (document, range) => {
                        return aiProvider.provideSuggestions(document, range);
                    }
                }
            )
        );
    }

    // Initial lint of open documents
    vscode.workspace.textDocuments.forEach(document => {
        if (isEnabledForDocument(document)) {
            linter.lint(document);
        }
    });

    // Register all disposables
    context.subscriptions.push(linter, aiProvider, hintsProvider, ui);
    
    vscode.workspace.onDidOpenTextDocument(async document => {
        if (isEnabledForDocument(document)) {
            console.log('Checking document:', document.uri.toString());
            const editor = vscode.window.activeTextEditor;
            if (editor && editor.document === document) {
                const range = new vscode.Range(
                    document.positionAt(0),
                    document.positionAt(document.getText().length)
                );
                const suggestions = await aiProvider.provideSuggestions(document, range);
                console.log('Found suggestions:', suggestions.length);
            }
        }
    });
}

function isEnabledForDocument(document: vscode.TextDocument): boolean {
    const supportedLanguages = ['html', 'typescript', 'javascript', 'typescriptreact', 'javascriptreact'];
    return supportedLanguages.includes(document.languageId);
}

export function deactivate() {}