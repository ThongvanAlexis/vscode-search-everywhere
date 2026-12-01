/** How results look: icons and location strings. No `vscode` import, so it can be unit tested. */
import type { IndexedFile } from '../matching/fileIndex';

const CODE = new Set([
  'py', 'pyi', 'pyx', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'java', 'kt', 'kts', 'go', 'rs', 'c', 'h', 'cpp',
  'hpp', 'cc', 'cs', 'rb', 'php', 'swift', 'scala', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'sql', 'lua', 'r', 'dart',
  'html', 'htm', 'css', 'scss', 'less', 'vue', 'svelte',
]);
const CONFIG = new Set(['toml', 'ini', 'cfg', 'conf', 'yaml', 'yml', 'env', 'properties', 'xml', 'lock']);
const MEDIA = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'svg', 'ico', 'webp', 'mp4', 'mov', 'avi', 'mkv', 'mp3', 'wav']);
const ARCHIVE = new Set(['zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'whl', 'jar']);

/** Codicon id for a file name. */
export function fileIcon(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'json' || ext === 'jsonc') return 'json';
  if (ext === 'pdf') return 'file-pdf';
  if (ext === 'txt' || ext === 'log' || ext === 'csv' || ext === 'rst') return 'file-text';
  if (CODE.has(ext)) return 'file-code';
  if (CONFIG.has(ext) || name.startsWith('.')) return 'gear';
  if (MEDIA.has(ext)) return 'file-media';
  if (ARCHIVE.has(ext)) return 'file-zip';
  return 'file';
}

/**
 * Where a file lives, as PyCharm prints it next to the name: the parent path from the workspace
 * folder name, with the platform separator (`GitPane\build\tools` on Windows).
 */
export function fileLocation(file: IndexedFile, separator: string): string {
  const parent = file.parentPath.slice(0, -1);
  return separator === '/' ? parent : parent.replaceAll('/', separator);
}

/** Collapses whitespace and cuts long lines around the first match, for the Text tab. */
export function previewLine(text: string, matchStart: number, maxLength = 120): string {
  const leading = text.length - text.trimStart().length;
  let start = leading;
  if (matchStart - start > maxLength / 2) start = matchStart - Math.floor(maxLength / 4);
  let preview = text.slice(start, start + maxLength).replace(/\s+/g, ' ').trimEnd();
  if (start > leading) preview = '…' + preview;
  if (start + maxLength < text.trimEnd().length) preview += '…';
  return preview;
}
