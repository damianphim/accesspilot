import * as vscode from 'vscode';

export class ConfigManager {
    private static readonly CONFIG_SECTION = 'accesspilot';

    static get<T>(setting: string, defaultValue?: T): T {
        return vscode.workspace
            .getConfiguration(this.CONFIG_SECTION)
            .get<T>(setting, defaultValue as T);
    }

    static async update(setting: string, value: any, target: vscode.ConfigurationTarget = vscode.ConfigurationTarget.Global) {
        await vscode.workspace
            .getConfiguration(this.CONFIG_SECTION)
            .update(setting, value, target);
    }

    static getAll() {
        return {
            useAI: this.get<boolean>('useAI', false),
            inlineHints: this.get<boolean>('inlineHints', true),
            hintStyle: this.get<string>('hintStyle', 'both'),
            severityLevel: this.get<string>('severityLevel', 'warning'),
            checkOnSave: this.get<boolean>('checkOnSave', true),
            ignoredRules: this.get<string[]>('ignoredRules', [])
        };
    }
}