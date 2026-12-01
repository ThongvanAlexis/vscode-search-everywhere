/**
 * Most-recently-used list, the equivalent of PyCharm's `EditorHistoryManager` file list.
 * Keys are URI strings. The newest entry is first.
 */
export class RecentHistory {
  private keys: string[];

  constructor(
    private readonly max: number,
    initial: readonly string[] = [],
  ) {
    this.keys = [...new Set(initial)].slice(0, max);
  }

  /** Moves `key` to the front. Returns true when the list changed. */
  touch(key: string): boolean {
    if (this.keys[0] === key) return false;
    this.keys = [key, ...this.keys.filter((k) => k !== key)].slice(0, this.max);
    return true;
  }

  remove(key: string): boolean {
    const before = this.keys.length;
    this.keys = this.keys.filter((k) => k !== key);
    return this.keys.length !== before;
  }

  /** Newest first. */
  list(): readonly string[] {
    return this.keys;
  }
}
