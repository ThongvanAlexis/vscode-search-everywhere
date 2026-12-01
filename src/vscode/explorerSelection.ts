/**
 * Which workspace folder is selected in the file explorer.
 *
 * VS Code has no API for the explorer selection (docs/02). Its own "Copy Path" command does know it
 * when the explorer has focus, so this runs that command, reads the clipboard and puts the previous
 * text back. Only used when Shift Shift is pressed with the explorer focused.
 */
import * as vscode from 'vscode';

export async function explorerSelectedProject(): Promise<vscode.WorkspaceFolder | undefined> {
  const previous = await vscode.env.clipboard.readText();
  let copied: string;
  try {
    await vscode.commands.executeCommand('copyFilePath');
    copied = await vscode.env.clipboard.readText();
  } finally {
    if ((await vscode.env.clipboard.readText()) !== previous) {
      await vscode.env.clipboard.writeText(previous);
    }
  }
  // Several selected items come one per line; the first one decides.
  const first = copied.split(/\r?\n/)[0]?.trim();
  if (!first) return undefined;
  return vscode.workspace.getWorkspaceFolder(vscode.Uri.file(first));
}
