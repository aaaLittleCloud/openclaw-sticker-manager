/**
 * openclaw-sticker-manager — shared input validation.
 */
import path from 'node:path';

/** Collection folder names are single path segments; invalid values yield undefined. */
export function safeCollectionName(raw: string): string | undefined {
  const s = raw.trim();
  if (s === '' || s.includes('/') || s.includes('\\') || s === '.' || s === '..' || path.isAbsolute(s)
      || /[\u0000-\u001f\u007f]/.test(s)) {
    return undefined;
  }
  return s;
}

/** Trim to a bounded length on Unicode code-point boundaries, never splitting a surrogate pair. */
export function truncate(raw: string, maxCharacters: number): string {
  return Array.from(raw).slice(0, maxCharacters).join('');
}
