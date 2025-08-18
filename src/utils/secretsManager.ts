import * as vscode from 'vscode';

export class SecretsManager {
    private static readonly SECRET_KEY = 'accesspilot.openai.apikey';
    private static context: vscode.ExtensionContext;

    static initialize(context: vscode.ExtensionContext) {
        this.context = context;
    }

    static async getApiKey(): Promise<string | undefined> {
        return this.context?.secrets.get(this.SECRET_KEY);
    }

    static async setApiKey(key: string): Promise<void> {
        if (!this.context) {
            throw new Error('SecretsManager not initialized');
        }
        await this.context.secrets.store(this.SECRET_KEY, key);
    }

    static async deleteApiKey(): Promise<void> {
        if (!this.context) {
            throw new Error('SecretsManager not initialized');
        }
        await this.context.secrets.delete(this.SECRET_KEY);
    }
}