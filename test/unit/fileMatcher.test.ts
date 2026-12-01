import { describe, expect, it } from 'vitest';
import { buildSnapshot, makeIndexedFile, type IndexedFile } from '../../src/matching/fileIndex';
import { EXACT_MATCH_DEGREE, parseFilePattern, sanitizePattern, searchFiles } from '../../src/matching/fileMatcher';
import { NO_PROXIMITY, type ProximityContext } from '../../src/ranking/proximity';

function file(fullName: string): IndexedFile {
  return makeIndexedFile(`file:///work/${fullName}`, fullName, `C:/work/${fullName}`);
}

const FILES = [
  file('Proj/tools/capture_dialogs.py'),
  file('Proj/build/a/tools/capture_dialogs.py'),
  file('Proj/docs/capture.md'),
  file('Proj/src/my_capture.py'),
  file('Proj/src/caption.py'),
  file('Proj/src/utils/http_server.py'),
  file('Proj/src/HTTPServer.py'),
  file('Proj/tests/test_capture.py'),
  file('Proj/README.md'),
];
const index = buildSnapshot(FILES);

function names(pattern: string, proximity: ProximityContext = NO_PROXIMITY): string[] {
  return searchFiles(index, pattern, { proximity, limit: 100 }).map((m) => m.file.fullName);
}

/** What Search Everywhere shows: sorted by weight, highest first, keeping emission order on ties. */
function displayed(pattern: string, proximity: ProximityContext = NO_PROXIMITY): string[] {
  return searchFiles(index, pattern, { proximity, limit: 100 })
    .map((m, i) => ({ m, i }))
    .sort((a, b) => b.m.weight - a.m.weight || a.i - b.i)
    .map((x) => x.m.file.fullName);
}

describe('parseFilePattern', () => {
  it('splits a line and column suffix', () => {
    expect(parseFilePattern('foo.py:12')).toEqual({ pattern: 'foo.py', line: 12 });
    expect(parseFilePattern('foo.py:12:5')).toEqual({ pattern: 'foo.py', line: 12, column: 5 });
    expect(parseFilePattern('foo.py line 7')).toEqual({ pattern: 'foo.py', line: 7 });
    expect(parseFilePattern('foo.py(3, 4)')).toEqual({ pattern: 'foo.py', line: 3, column: 4 });
  });

  it('leaves a plain pattern alone', () => {
    expect(parseFilePattern('capt')).toEqual({ pattern: 'capt' });
  });
});

describe('sanitizePattern', () => {
  it('normalises slashes like getSanitizedPattern', () => {
    expect(sanitizePattern('\\tools\\capt\\')).toBe('tools/capt');
    expect(sanitizePattern('./tools/capt')).toBe('tools/capt');
  });
});

describe('searchFiles', () => {
  it('puts names starting with the pattern first, grouped by name without extension', () => {
    expect(displayed('capt')).toEqual([
      'Proj/src/caption.py',
      'Proj/docs/capture.md',
      'Proj/tools/capture_dialogs.py',
      'Proj/build/a/tools/capture_dialogs.py',
      'Proj/src/my_capture.py',
      'Proj/tests/test_capture.py',
    ]);
  });

  it('gives the start-match bonus to names that begin with the pattern', () => {
    const weights = new Map(searchFiles(index, 'capt', { proximity: NO_PROXIMITY, limit: 100 }).map((m) => [m.file.fullName, m.weight]));
    expect(weights.get('Proj/tools/capture_dialogs.py')).toBe(11003);
    expect(weights.get('Proj/src/my_capture.py')).toBe(1002);
  });

  it('breaks ties between files of the same name by proximity, then depth', () => {
    const fromBuild: ProximityContext = {
      openFiles: new Set(),
      currentDirectory: 'Proj/build/a/tools/',
      currentRoot: 'Proj',
    };
    expect(names('capture_dialogs')).toEqual(['Proj/tools/capture_dialogs.py', 'Proj/build/a/tools/capture_dialogs.py']);
    expect(names('capture_dialogs', fromBuild)).toEqual(['Proj/build/a/tools/capture_dialogs.py', 'Proj/tools/capture_dialogs.py']);

    const opened: ProximityContext = {
      openFiles: new Set(['file:///work/Proj/build/a/tools/capture_dialogs.py']),
      currentDirectory: undefined,
      currentRoot: undefined,
    };
    expect(names('capture_dialogs', opened)[0]).toBe('Proj/build/a/tools/capture_dialogs.py');
  });

  it('matches camel humps and word starts', () => {
    expect(names('HTS')).toContain('Proj/src/HTTPServer.py');
    expect(names('htse')).toEqual(expect.arrayContaining(['Proj/src/utils/http_server.py']));
  });

  it('filters and weights by the directory part of the pattern', () => {
    expect(displayed('tools/capt')).toEqual(['Proj/tools/capture_dialogs.py', 'Proj/build/a/tools/capture_dialogs.py']);
    expect(displayed('build/capt')).toEqual(['Proj/build/a/tools/capture_dialogs.py']);
    expect(names('nowhere/capt')).toEqual([]);
  });

  it('adds the exact-match bonus when the full path ends with the pattern', () => {
    const [first] = searchFiles(index, 'docs/capture.md', { proximity: NO_PROXIMITY, limit: 100 });
    expect(first?.file.fullName).toBe('Proj/docs/capture.md');
    expect(first!.weight).toBeGreaterThanOrEqual(EXACT_MATCH_DEGREE);
  });

  it('accepts a pasted absolute path', () => {
    const [first] = searchFiles(index, 'C:\\work\\Proj\\README.md', { proximity: NO_PROXIMITY, limit: 100 });
    expect(first).toEqual({ file: FILES[8], weight: EXACT_MATCH_DEGREE });
  });

  it('finds a file when the leading letters of the pattern are its directory (slashless matching)', () => {
    expect(names('toolscapt')).toContain('Proj/tools/capture_dialogs.py');
  });

  it('stops at the limit', () => {
    expect(searchFiles(index, 'p', { proximity: NO_PROXIMITY, limit: 2 })).toHaveLength(2);
  });
});
