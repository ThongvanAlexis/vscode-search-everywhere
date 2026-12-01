/**
 * Runs inside a real VS Code (see runTest.ts). Checks what unit tests cannot: that VS Code's QuickPick
 * really leaves our order alone, and that the popup finds, orders and opens results end to end.
 */
import * as assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { opaqueLabel, WORD_JOINER } from '../../src/core/quickPickText';
import type { SearchEverywhereApi } from '../../src/extension';

type Check = [name: string, body: () => Promise<void>];

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const plain = (label: string): string => label.replaceAll(WORD_JOINER, '');

async function waitFor<T>(what: string, probe: () => T | undefined | false, timeoutMs = 15000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = probe();
    if (value !== undefined && value !== false) return value;
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

/** What VS Code puts first after typing `value` into a QuickPick holding ['xcapture', 'capture']. */
async function firstAfterTyping(opaque: boolean, value: string): Promise<string> {
  const qp = vscode.window.createQuickPick();
  qp.matchOnDescription = false;
  qp.matchOnDetail = false;
  qp.items = ['xcapture', 'capture'].map((label) => ({ label: opaque ? opaqueLabel(label) : label, alwaysShow: true }));
  qp.show();
  await sleep(400);
  qp.value = value;
  await sleep(800);
  const first = qp.activeItems[0]?.label ?? '';
  qp.hide();
  qp.dispose();
  await sleep(200);
  return plain(first);
}

type Popup = NonNullable<SearchEverywhereApi['ui']['quickPickForTests']>;

/** Types `value` and waits until all contributors finished and the list stopped changing. */
async function typeAndSettle(qp: Popup, value: string): Promise<Popup['items']> {
  qp.value = value;
  await sleep(100);
  let last = '';
  let stableSince = Date.now();
  const start = Date.now();
  for (;;) {
    const snapshot = JSON.stringify(qp.items.map((i) => [i.label, i.description]));
    if (snapshot !== last) {
      last = snapshot;
      stableSince = Date.now();
    }
    if (!qp.busy && Date.now() - stableSince > 500) return qp.items;
    if (Date.now() - start > 20000) throw new Error(`results for "${value}" never settled`);
    await sleep(50);
  }
}

const labels = (items: Popup['items']): string[] => items.map((i) => plain(i.label));

/** Runs sendKeys.ps1 (real key presses in the test window) and returns what it printed. */
function sendKeys(extensionPath: string, keys: string): Promise<string> {
  const script = path.join(extensionPath, 'test', 'integration', 'sendKeys.ps1');
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Keys', keys],
      { timeout: 15000 },
      (error, stdout) => resolve(error ? `error: ${error.message}` : stdout.trim()),
    );
  });
}

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension<SearchEverywhereApi>('local.search-everywhere');
  assert.ok(extension, 'extension not loaded');
  const api = await extension.activate();
  const root = vscode.workspace.workspaceFolders![0]!.uri;
  const open = async (relative: string): Promise<void> => {
    await vscode.window.showTextDocument(vscode.Uri.joinPath(root, relative), { preview: false });
    await sleep(200);
  };

  const checks: Check[] = [
    [
      'control: VS Code re-sorts plain labels (so the next check means something)',
      async () => assert.equal(await firstAfterTyping(false, 'capt'), 'capture'),
    ],
    [
      'labels with U+2060 keep our order',
      async () => assert.equal(await firstAfterTyping(true, 'capt'), 'xcapture'),
    ],
    [
      'control: a real * makes VS Code match the labels again',
      async () => assert.equal(await firstAfterTyping(true, 'c*e'), 'capture'),
    ],
    [
      'the look-alike star keeps our order',
      async () => assert.equal(await firstAfterTyping(true, 'c∗e'), 'xcapture'),
    ],
    [
      'All tab: recent file first, then PyCharm order, excluded folders left out',
      async () => {
        await api.index.fresh();
        await open('docs/capture.md');
        await open('src/caption.py');
        api.ui.show('all');
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        const items = await typeAndSettle(qp, 'capt');
        const names = labels(items);
        assert.equal(names[0], 'capture.md', `got ${names.join(', ')}`);
        const tools = items.findIndex((i) => i.description?.endsWith('tools') && !i.description.includes('build'));
        const build = items.findIndex((i) => i.description?.includes('build'));
        assert.ok(tools >= 0 && build > tools, `tools copy should come before the build copy: ${JSON.stringify(items.map((i) => [plain(i.label), i.description]))}`);
        assert.ok(!names.includes('capture_venv.py'), '.venv must be excluded');
        assert.ok(names.includes('caption.py'), 'the shown file still appears through the files contributor');
      },
    ],
    [
      'typing * shows the look-alike in the input',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        qp.value = 'cap*';
        await waitFor('star replaced', () => qp.value === 'cap∗');
      },
    ],
    [
      'Tab switches to the next tab; Files tab filters by directory',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        await vscode.commands.executeCommand('searchEverywhere.nextTab');
        await vscode.commands.executeCommand('searchEverywhere.nextTab');
        assert.equal(api.ui.currentTab, 'files');
        const items = await typeAndSettle(qp, 'tools/capt');
        assert.deepEqual(labels(items), ['capture_dialogs.py', 'capture_dialogs.py']);
        assert.ok(!items[0]!.description!.includes('build'), 'shallower copy first');
      },
    ],
    [
      'Actions tab finds commands by title',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        api.ui.switchTab('actions');
        const names = labels(await typeAndSettle(qp, 'go to file'));
        assert.ok(names.includes('Search Everywhere: Go to File'), names.join(' | '));
      },
    ],
    [
      'Text tab finds file contents and opens the match',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        api.ui.switchTab('text');
        const items = await typeAndSettle(qp, 'needle_text_marker');
        assert.equal(items.length, 1, JSON.stringify(items.map((i) => i.description)));
        assert.ok(items[0]!.description!.startsWith('capture.md:3'), items[0]!.description);
        await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
        const editor = await waitFor('editor', () => {
          const e = vscode.window.activeTextEditor;
          return e?.document.uri.path.endsWith('docs/capture.md') && e.selection.start.line === 2 ? e : undefined;
        });
        assert.equal(editor.selection.start.character, 0);
        assert.equal(api.ui.visible, false);
      },
    ],
    [
      'pressing Shift twice on the keyboard opens the popup, pressing Tab changes tab',
      async () => {
        if (process.platform !== 'win32') {
          console.log('       (skipped: the key presses are sent with a Windows API)');
          return;
        }
        assert.equal(api.ui.visible, false);
        await open('src/caption.py');
        const shift = await sendKeys(extension.extensionPath, 'shift,shift');
        assert.equal(shift, 'pressed', `keys not sent: ${shift}`);
        await waitFor('popup opened by Shift Shift', () => api.ui.visible, 3000);
        assert.equal(api.ui.currentTab, 'all');
        await sleep(300);
        const tab = await sendKeys(extension.extensionPath, 'tab');
        assert.equal(tab, 'pressed', `keys not sent: ${tab}`);
        await waitFor('Classes tab after Tab', () => api.ui.currentTab === 'classes', 3000);
        api.ui.quickPickForTests?.hide();
      },
    ],
  ];

  const failures: string[] = [];
  for (const [name, body] of checks) {
    try {
      await body();
      console.log(`  ok   ${name}`);
    } catch (error) {
      failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      console.log(`  FAIL ${name}\n       ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length > 0) throw new Error(`${failures.length} integration check(s) failed`);
}
