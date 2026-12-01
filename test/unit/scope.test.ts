import { describe, expect, it } from 'vitest';
import { EVERYTHING, isInScope, projectScope, scopeTitle } from '../../src/core/scope';

describe('search scope', () => {
  const frontend = projectScope('frontend', 'file:///c%3A/projects/frontend/');

  it('keeps files of the project and drops the others', () => {
    expect(isInScope('file:///c%3A/projects/frontend/src/app.py', frontend)).toBe(true);
    expect(isInScope('file:///c%3A/projects/frontend', frontend)).toBe(true);
    expect(isInScope('file:///c%3A/projects/backend/src/app.py', frontend)).toBe(false);
  });

  it('does not mistake a folder sharing a prefix for the project', () => {
    expect(isInScope('file:///c%3A/projects/frontend_old/a.py', frontend)).toBe(false);
  });

  it('lets everything through for EVERYTHING', () => {
    expect(isInScope('file:///anywhere/at/all.txt', EVERYTHING)).toBe(true);
  });

  it('names the scope for the title line', () => {
    expect(scopeTitle(frontend)).toBe('Searching in project frontend');
    expect(scopeTitle(EVERYTHING)).toBe('Searching in EVERYTHING');
  });
});
