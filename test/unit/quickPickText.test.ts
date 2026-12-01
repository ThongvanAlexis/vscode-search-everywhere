import { describe, expect, it } from 'vitest';
import { fileIcon, fileLocation, previewLine } from '../../src/core/presentation';
import { escapeIcons, fromInputValue, opaqueLabel, toInputValue, WORD_JOINER } from '../../src/core/quickPickText';
import { makeIndexedFile } from '../../src/matching/fileIndex';

describe('opaqueLabel', () => {
  it('puts a word joiner between every character and looks the same once joiners are removed', () => {
    const label = opaqueLabel('capture.py');
    expect(label).toBe(['c', 'a', 'p', 't', 'u', 'r', 'e', '.', 'p', 'y'].join(WORD_JOINER));
    expect(label.replaceAll(WORD_JOINER, '')).toBe('capture.py');
  });

  it('defeats a contiguous substring search, which is what the QuickPick filter tries', () => {
    expect(opaqueLabel('capture.py').toLowerCase().includes('capt')).toBe(false);
    expect(new RegExp('capt', 'i').test(opaqueLabel('capture.py'))).toBe(false);
  });

  it('keeps characters outside the BMP whole', () => {
    expect(opaqueLabel('a😀b').split(WORD_JOINER)).toEqual(['a', '😀', 'b']);
  });
});

describe('escapeIcons', () => {
  it('stops $(name) from being rendered as an icon', () => {
    expect(escapeIcons('cost $(x).txt')).toBe(`cost $${WORD_JOINER}(x).txt`);
  });
});

describe('star look-alike', () => {
  it('round-trips', () => {
    expect(toInputValue('*capt*')).toBe('∗capt∗');
    expect(fromInputValue(toInputValue('a*b'))).toBe('a*b');
  });
});

describe('presentation', () => {
  it('picks icons by extension', () => {
    expect(fileIcon('capture.py')).toBe('file-code');
    expect(fileIcon('README.md')).toBe('markdown');
    expect(fileIcon('.gitignore')).toBe('gear');
    expect(fileIcon('photo.PNG')).toBe('file-media');
    expect(fileIcon('Makefile')).toBe('file');
  });

  it('prints the location with the platform separator', () => {
    const file = makeIndexedFile('k', 'GitPane/build/tools/capture.py', 'C:/x/capture.py');
    expect(fileLocation(file, '\\')).toBe('GitPane\\build\\tools');
    expect(fileLocation(file, '/')).toBe('GitPane/build/tools');
  });

  it('trims and shortens a matched line', () => {
    expect(previewLine('    def   capture(self):', 10)).toBe('def capture(self):');
    const long = 'x'.repeat(300) + 'MATCH' + 'y'.repeat(300);
    const preview = previewLine(long, 300);
    expect(preview.startsWith('…')).toBe(true);
    expect(preview.endsWith('…')).toBe(true);
    expect(preview).toContain('MATCH');
  });
});
