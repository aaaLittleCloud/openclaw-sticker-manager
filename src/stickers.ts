/**
 * openclaw-sticker-manager — read-only sticker collection reader.
 *
 * The user owns all files. The plugin reads the configured directory and resolves absolute paths;
 * it never creates, copies, moves or deletes a file.
 *
 * Layout: <stickersDir>/<collection>/stickers.json maps file names to descriptions, e.g.
 * { "1.gif": "happy cat", "2.gif": { "description": "..." } }.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { ResolvedConfig } from './config.js';
import { logDebug, logWarn, logError } from './logger.js';
import { safeCollectionName, truncate } from './validate.js';

/** One sticker file resolved to an absolute path plus user-facing metadata. */
export interface StickerEntry {
  /** Path of the file relative to its collection folder, POSIX separators. */
  key: string;
  /** Collection folder name. */
  collection: string;
  /** Human-readable description from the collection's stickers.json. */
  description: string;
  /** Absolute path the model can pass to its message tool. */
  absolutePath: string;
}

const COLLECTION_MANIFEST = 'stickers.json';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_DESCRIPTION_LENGTH = 300;

type ManifestValue = string | { description?: unknown };
type Manifest = Record<string, ManifestValue>;

/** Reduce a metadata value to one bounded single-line field. */
function cleanField(raw: string, maxLength: number): string {
  return truncate(raw.replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/\s+/g, ' ').trim(), maxLength);
}

/** Accept only relative POSIX paths made of real segments. */
function safeFileKey(raw: string): string | undefined {
  const s = raw.trim();
  if (s === '' || s.includes('\\') || path.isAbsolute(s) || /[\u0000-\u001f\u007f]/.test(s)) {
    return undefined;
  }
  const parts = s.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return undefined;
  return parts.join('/');
}

/** Check that no component from root to target is a symlink. */
function isPlainInside(root: string, target: string, wantFile: boolean): boolean {
  const relative = path.relative(root, target);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  let cursor = root;
  for (const part of relative.split(path.sep)) {
    cursor = path.join(cursor, part);
    try {
      const stat = fs.lstatSync(cursor);
      if (stat.isSymbolicLink()) return false;
      if (cursor === target && !(wantFile ? stat.isFile() : stat.isDirectory())) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** Read a collection manifest. A missing or unusable file yields no stickers. */
function readManifest(collectionDir: string, collection: string): Manifest {
  const file = path.join(collectionDir, COLLECTION_MANIFEST);
  try {
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink()) {
      logWarn('stickers: collection', collection, 'stickers.json is a symlink; skipping collection');
      return {};
    }
    if (!stat.isFile()) {
      logWarn('stickers: collection', collection, 'has a non-file stickers.json; skipping collection');
      return {};
    }
    if (stat.size > MAX_MANIFEST_BYTES) {
      logWarn('stickers: collection', collection, 'stickers.json exceeds', MAX_MANIFEST_BYTES, 'bytes; skipping collection');
      return {};
    }
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      logWarn('stickers: collection', collection, 'stickers.json must contain an object; skipping collection');
      return {};
    }
    return parsed as Manifest;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'ENOENT') {
      logWarn('stickers: cannot read stickers.json for collection', collection, error);
    }
    return {};
  }
}

/** Resolve the description from one manifest value. */
function readDescription(value: ManifestValue): string | undefined {
  if (typeof value === 'string') return cleanField(value, MAX_DESCRIPTION_LENGTH);
  if (!value || typeof value !== 'object') return undefined;
  return typeof value.description === 'string'
    ? cleanField(value.description, MAX_DESCRIPTION_LENGTH)
    : undefined;
}

/** Fallback description from the file name: extension removed, `-` / `_` turned into spaces. */
function fallbackDescription(key: string): string {
  return cleanField(path.basename(key).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), MAX_DESCRIPTION_LENGTH);
}

/** Read one collection folder into entries. Only real files inside the root are returned. */
function readCollection(root: string, collection: string): StickerEntry[] {
  if (!safeCollectionName(collection)) {
    logWarn('stickers: skipped unsafe collection name', collection);
    return [];
  }
  const collectionDir = path.join(root, collection);
  if (!isPlainInside(root, collectionDir, false)) {
    logWarn('stickers: collection folder is missing, a symlink, or not a directory', collectionDir);
    return [];
  }
  const manifest = readManifest(collectionDir, collection);
  logDebug(`stickers: collection ${collection} manifest loaded; entries=${Object.keys(manifest).length}`);
  const entries: StickerEntry[] = [];
  for (const [rawKey, value] of Object.entries(manifest)) {
    const key = safeFileKey(rawKey);
    if (!key) {
      logWarn('stickers: skipped unsafe file key in', collection, rawKey);
      continue;
    }
    const absolutePath = path.resolve(collectionDir, ...key.split('/'));
    if (!isPlainInside(collectionDir, absolutePath, true)) {
      logWarn('stickers: skipped missing, linked, or non-file sticker', absolutePath);
      continue;
    }
    const description = readDescription(value);
    entries.push({
      key,
      collection,
      description: description && description !== '' ? description : fallbackDescription(key),
      absolutePath,
    });
  }
  logDebug(`stickers: collection ${collection} read; usable=${entries.length}`);
  return entries;
}

/** Collect stickers from the allowed collections, sorted by collection then relative key. */
export function collectStickers(config: ResolvedConfig, allowedCollections: string[]): StickerEntry[] {
  const root = path.resolve(config.stickersDir);
  logDebug(`stickers: scan start; root=${root} allowed=${allowedCollections.length}`);
  try {
    const stat = fs.lstatSync(root);
    if (stat.isSymbolicLink()) {
      logError('stickers: stickersDir is a symlink', root);
      return [];
    }
    if (!stat.isDirectory()) {
      logError('stickers: stickersDir is not a directory', root);
      return [];
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      logError('stickers: stickersDir does not exist', root);
    } else {
      logError('stickers: cannot access stickersDir', root, error);
    }
    return [];
  }
  const stickers: StickerEntry[] = [];
  for (const collection of allowedCollections) {
    stickers.push(...readCollection(root, collection));
  }
  stickers.sort((a, b) => {
    const c = a.collection.localeCompare(b.collection);
    return c !== 0 ? c : a.key.localeCompare(b.key);
  });
  logDebug(`stickers: scan finished; total=${stickers.length}`);
  return stickers;
}
