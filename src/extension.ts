import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('searchEverywhere.open', () => {
      void vscode.window.showInformationMessage('Search Everywhere: not implemented yet');
    }),
  );
}

export function deactivate(): void {
  // Nothing to clean up: every disposable is registered in context.subscriptions.
}
