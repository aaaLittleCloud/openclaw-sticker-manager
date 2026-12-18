/** Common bounded input helpers. */
import path from 'node:path';

/** True when a collection folder name is a single safe path segment. */
export function isValidCollectionName(raw: string): boolean {
  const s = raw.trim();
  return s !== '' && !s.includes('/') && !s.includes('\\') && s !== '.' && s !== '..'
    && !path.isAbsolute(s) && !/[\u0000-\u001f\u007f]/.test(s);
}

/** Trim to a bounded length on Unicode code-point boundaries, never splitting a surrogate pair. */
export function truncate(raw: string, maxCharacters: number): string {
  return Array.from(raw).slice(0, maxCharacters).join('');
}

/** Reduce untrusted text to one bounded, single-line field safe to display or log. */
export function oneLine(raw: string, maxCharacters: number): string {
  return truncate(raw.replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/\s+/g, ' ').trim(), maxCharacters);
}
