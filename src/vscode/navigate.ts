import * as vscode from 'vscode';
import type { ResultAction } from '../core/types';

export interface NavigateOptions {
  /** Open in the editor group to the side ("Open In Right Split" in PyCharm). */
  readonly toSide: boolean;
}

/** Carries out what a selected result stands for. Returns false when the target is gone. */
export async function navigate(action: ResultAction, options: NavigateOptions): Promise<boolean> {
  const viewColumn = options.toSide ? vscode.ViewColumn.Beside : undefined;
  switch (action.kind) {
    case 'openFile':
    case 'openRange': {
      const uri = vscode.Uri.parse(action.uri);
      let selection: vscode.Range | undefined;
      if (action.kind === 'openRange') {
        selection = new vscode.Range(action.start.line, action.start.character, action.end.line, action.end.character);
      } else if (action.position) {
        const p = new vscode.Position(action.position.line, action.position.character);
        selection = new vscode.Range(p, p);
      }
      try {
        await vscode.workspace.fs.stat(uri);
      } catch {
        void vscode.window.showWarningMessage(`Search Everywhere: ${uri.fsPath} no longer exists.`);
        return false;
      }
      // vscode.open also handles images and other non-text files.
      const showOptions: vscode.TextDocumentShowOptions = {
        preview: false,
        ...(viewColumn !== undefined ? { viewColumn } : {}),
        ...(selection ? { selection } : {}),
      };
      await vscode.commands.executeCommand('vscode.open', uri, showOptions);
      if (selection && vscode.window.activeTextEditor?.document.uri.toString() === uri.toString()) {
        vscode.window.activeTextEditor.revealRange(selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }
      return true;
    }
    case 'runCommand':
      await vscode.commands.executeCommand(action.command);
      return true;
    case 'commandPalette':
      await vscode.commands.executeCommand('workbench.action.quickOpen', `>${action.query}`);
      return true;
  }
}
