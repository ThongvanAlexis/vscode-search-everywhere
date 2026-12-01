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
  const extension = vscode.extensions.getExtension<SearchEverywhereApi>('ThongvanAlexis.search-everywhere-pycharm-style');
  assert.ok(extension, 'extension not loaded');
  const api = await extension.activate();
  // fixture-workspace.code-workspace: two projects, like a multi-root workspace.
  const root = vscode.workspace.workspaceFolders![0]!.uri;
  const other = vscode.workspace.workspaceFolders![1]!.uri;
  const open = async (relative: string, folder = root): Promise<void> => {
    await vscode.window.showTextDocument(vscode.Uri.joinPath(folder, relative), { preview: false });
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
      'project scope: the title names the active project and the other project is left out',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        assert.equal(qp.title, 'Searching in project fixture-workspace');
        assert.ok(qp.prompt?.includes('[ All ]'), `tab row: ${qp.prompt}`);
        const names = labels(await typeAndSettle(qp, 'capt'));
        assert.ok(!names.includes('capture_other.py'), names.join(', '));
      },
    ],
    [
      'EVERYTHING searches every project, and switches back',
      async () => {
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        await vscode.commands.executeCommand('searchEverywhere.toggleEverything');
        assert.equal(qp.title, 'Searching in EVERYTHING');
        const everywhere = labels(await typeAndSettle(qp, 'capt '));
        assert.ok(everywhere.includes('capture_other.py'), everywhere.join(', '));
        const toggle = qp.buttons.find((b) => b.tooltip?.startsWith('EVERYTHING'));
        assert.equal(toggle?.toggle?.checked, true, 'the EVERYTHING button is checked');
        await vscode.commands.executeCommand('searchEverywhere.toggleEverything');
        assert.equal(qp.title, 'Searching in project fixture-workspace');
        const projectOnly = labels(await typeAndSettle(qp, 'capt'));
        assert.ok(!projectOnly.includes('capture_other.py'), projectOnly.join(', '));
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
      'a file of the other project in the editor makes that project the active one',
      async () => {
        await open('lib/capture_other.py', other);
        api.ui.show('all');
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        assert.equal(qp.title, 'Searching in project fixture-other');
        const names = labels(await typeAndSettle(qp, 'capt'));
        assert.ok(!names.includes('capture_dialogs.py'), names.join(', '));
        qp.hide();
        await waitFor('popup closed', () => !api.ui.visible);
      },
    ],
    [
      'explorer context menu: searches the project of the clicked folder',
      async () => {
        await open('src/caption.py');
        await vscode.commands.executeCommand('searchEverywhere.openInProject', vscode.Uri.joinPath(other, 'lib'));
        const qp = await waitFor('popup', () => api.ui.quickPickForTests);
        assert.equal(qp.title, 'Searching in project fixture-other');
        const names = labels(await typeAndSettle(qp, 'capt'));
        assert.ok(names.includes('capture_other.py') && !names.includes('capture_dialogs.py'), names.join(', '));
        qp.hide();
        await waitFor('popup closed', () => !api.ui.visible);
      },
    ],
    [
      'keyboard: Shift Shift opens the popup, Tab changes tab, Shift Shift again toggles EVERYTHING',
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
        assert.equal(api.ui.quickPickForTests?.title, 'Searching in project fixture-workspace');
        await sleep(300);
        const again = await sendKeys(extension.extensionPath, 'shift,shift');
        assert.equal(again, 'pressed', `keys not sent: ${again}`);
        await waitFor('EVERYTHING after Shift Shift in the popup', () => api.ui.quickPickForTests?.title === 'Searching in EVERYTHING', 3000);
        api.ui.quickPickForTests?.hide();
      },
    ],
    [
      'keyboard: Shift Shift in the explorer searches the selected project root, clipboard left as it was',
      async () => {
        if (process.platform !== 'win32') return;
        await waitFor('popup closed', () => !api.ui.visible);
        await open('src/caption.py'); // the editor shows the first project...
        await vscode.env.clipboard.writeText('clipboard-before');
        await vscode.commands.executeCommand('revealInExplorer', other); // ...the explorer selects the second
        await sleep(600);
        const keys = await sendKeys(extension.extensionPath, 'shift,shift');
        assert.equal(keys, 'pressed', `keys not sent: ${keys}`);
        await waitFor('popup opened from the explorer', () => api.ui.visible, 3000);
        await waitFor(
          'the selected project in the title',
          () => api.ui.quickPickForTests?.title === 'Searching in project fixture-other',
          3000,
        ).catch((error: unknown) => {
          throw new Error(`${String(error)}; title was "${api.ui.quickPickForTests?.title}"`);
        });
        assert.equal(await vscode.env.clipboard.readText(), 'clipboard-before');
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
