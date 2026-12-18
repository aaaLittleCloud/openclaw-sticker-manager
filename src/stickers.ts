/**
 * openclaw-sticker-manager — sticker collection reader with bounded manifest bootstrap.
 *
 * The user owns all sticker files under <agent workspace>/stickers. The plugin resolves absolute
 * paths and never creates, copies, moves or deletes a sticker file. At tool creation it may create
 * a missing stickers.json for a collection that already contains images; it never overwrites an
 * existing manifest.
 *
 * Layout: <workspace>/stickers/<collection>/stickers.json maps file names to descriptions, e.g.
 * { "1.gif": "happy cat", "2.gif": { "description": "..." } }.
 */
import fs from 'node:fs';
import path from 'node:path';
import { logDebug, logInfo, logWarn } from './logger.js';
import { isValidCollectionName, truncate } from './validate.js';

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

/** One scan problem, reduced to bounded single-line text for a status report. */
export interface StickerIssue {
  /** Collection folder that caused the problem, or "<root>" for the stickers folder itself. */
  scope: string;
  /** Short reason the folder, manifest or file was skipped. */
  detail: string;
}

const COLLECTION_MANIFEST = 'stickers.json';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_DESCRIPTION_LENGTH = 300;

/** File extensions treated as stickers when bootstrapping a missing manifest. */
const IMAGE_EXTENSIONS = new Set([
  '.gif', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg', '.avif', '.apng', '.ico',
]);

/** True when a file name has a recognized image extension. */
function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase());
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

/** List a collection directory's direct image files, skipping links and hidden entries. */
function listImageFiles(collectionDir: string): string[] {
  const out: string[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(collectionDir);
  } catch (error) {
    logWarn('stickers: cannot list collection folder', collectionDir, error);
    return out;
  }
  for (const name of names) {
    if (name.startsWith('.') || !isImageFile(name)) continue;
    const file = path.join(collectionDir, name);
    try {
      const stat = fs.lstatSync(file);
      if (stat.isFile() && !stat.isSymbolicLink()) out.push(name);
    } catch {
      // Ignore entries that disappear or cannot be inspected.
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * Create a missing stickers.json for a collection that already holds image files. Returns true only
 * when this call wrote the file. Never opens an existing manifest for writing, so user descriptions
 * are never overwritten.
 */
function bootstrapManifest(root: string, collection: string): boolean {
  const collectionDir = path.join(root, collection);
  if (!isPlainInside(root, collectionDir, false)) {
    logDebug('stickers: collection folder is missing, a symlink, or not a directory', collectionDir);
    return false;
  }
  const manifest = path.join(collectionDir, COLLECTION_MANIFEST);
  if (fs.existsSync(manifest)) return false;
  const images = listImageFiles(collectionDir);
  if (images.length === 0) return false;
  const manifestData: Record<string, string> = {};
  for (const name of images) manifestData[name] = '';
  try {
    // wx fails if the file appeared after the existsSync check; that is fine.
    fs.writeFileSync(manifest, JSON.stringify(manifestData, null, 2) + '\n', { flag: 'wx' });
    logInfo('stickers: created missing stickers.json for collection', collection, 'images=', images.length);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== 'EEXIST') {
      logWarn('stickers: failed to create stickers.json for collection', collection, error);
    }
    return false;
  }
}

/**
 * List the collection folders directly under a stickers root. Skips hidden entries, unsafe names,
 * symlinks and non-directories. A caller passing `issues` also gets the reason for each skip.
 */
function listCollections(root: string, issues?: StickerIssue[]): string[] {
  let names: string[];
  try {
    const stat = fs.lstatSync(root);
    if (stat.isSymbolicLink()) {
      logWarn('stickers: stickers folder is a symlink', root);
      noteIssue(issues, '<root>', 'stickers folder is a symlink');
      return [];
    }
    if (!stat.isDirectory()) {
      logWarn('stickers: stickers folder is not a directory', root);
      noteIssue(issues, '<root>', 'stickers folder is not a directory');
      return [];
    }
    names = fs.readdirSync(root);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      // An unconfigured stickers folder is expected, not an error worth reporting.
      logDebug('stickers: stickers folder does not exist', root);
    } else {
      logWarn('stickers: cannot access stickers folder', root, error);
      noteIssue(issues, '<root>', 'stickers folder cannot be read');
    }
    return [];
  }
  const collections: string[] = [];
  for (const name of names) {
    if (name.startsWith('.')) continue;
    if (!isValidCollectionName(name)) {
      logDebug('stickers: skipped unsafe collection name', name);
      noteIssue(issues, name, 'invalid collection name');
      continue;
    }
    const dir = path.join(root, name);
    if (!isPlainInside(root, dir, false)) {
      logDebug('stickers: skipped linked or non-directory collection folder', dir);
      noteIssue(issues, name, 'collection folder is a symlink or not a directory');
      continue;
    }
    collections.push(name);
  }
  return collections.sort((a, b) => a.localeCompare(b));
}

/**
 * Create a missing stickers.json for every collection folder that contains image files. All
 * failures are logged and swallowed so the scan continues.
 */
export function bootstrapManifests(root: string): void {
  let created = 0;
  for (const collection of listCollections(root)) {
    if (bootstrapManifest(root, collection)) created += 1;
  }
  logInfo(`stickers: manifest bootstrap complete; created=${created}`);
}

type ManifestValue = string | { description?: unknown };
type Manifest = Record<string, ManifestValue>;

/** Reduce a metadata value to one bounded single-line field. */
function cleanField(raw: string, maxLength: number): string {
  return truncate(raw.replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/\s+/g, ' ').trim(), maxLength);
}

/** Record a scan problem when a collector is present; logs stay the source of full diagnostics. */
function noteIssue(issues: StickerIssue[] | undefined, scope: string, detail: string): void {
  if (!issues) return;
  issues.push({ scope: cleanField(scope, 80), detail: cleanField(detail, 120) });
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

/** Read a collection manifest. A missing or unusable file yields no stickers and records an issue. */
function readManifest(collectionDir: string, collection: string, issues?: StickerIssue[]): Manifest {
  const file = path.join(collectionDir, COLLECTION_MANIFEST);
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      // An empty folder is normal; only diagnose images without a manifest for status reports.
      if (issues && listImageFiles(collectionDir).length > 0) {
        noteIssue(issues, collection, 'images found but stickers.json is missing');
      }
    } else {
      logWarn('stickers: cannot read stickers.json for collection', collection, error);
      noteIssue(issues, collection, 'stickers.json cannot be read');
    }
    return {};
  }
  if (stat.isSymbolicLink()) {
    logWarn('stickers: collection', collection, 'stickers.json is a symlink; skipping collection');
    noteIssue(issues, collection, 'stickers.json is a symlink');
    return {};
  }
  if (!stat.isFile()) {
    logWarn('stickers: collection', collection, 'has a non-file stickers.json; skipping collection');
    noteIssue(issues, collection, 'stickers.json is not a file');
    return {};
  }
  if (stat.size > MAX_MANIFEST_BYTES) {
    logWarn('stickers: collection', collection, 'stickers.json exceeds', MAX_MANIFEST_BYTES, 'bytes; skipping collection');
    noteIssue(issues, collection, 'stickers.json exceeds 1 MB');
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    logWarn('stickers: cannot read stickers.json for collection', collection, error);
    noteIssue(issues, collection, 'stickers.json cannot be parsed');
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    logWarn('stickers: collection', collection, 'stickers.json must contain an object; skipping collection');
    noteIssue(issues, collection, 'stickers.json must be an object');
    return {};
  }
  return parsed as Manifest;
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
function readCollection(root: string, collection: string, issues?: StickerIssue[]): StickerEntry[] {
  const collectionDir = path.join(root, collection);
  if (!isPlainInside(root, collectionDir, false)) {
    logDebug('stickers: collection folder is missing, a symlink, or not a directory', collectionDir);
    noteIssue(issues, collection, 'collection folder is a symlink or not a directory');
    return [];
  }
  const manifest = readManifest(collectionDir, collection, issues);
  logDebug(`stickers: collection ${collection} manifest loaded; entries=${Object.keys(manifest).length}`);
  const entries: StickerEntry[] = [];
  for (const [rawKey, value] of Object.entries(manifest)) {
    const key = safeFileKey(rawKey);
    if (!key) {
      logDebug('stickers: skipped unsafe file key in', collection, rawKey);
      noteIssue(issues, collection, `skipped unsafe file key: ${rawKey}`);
      continue;
    }
    const absolutePath = path.resolve(collectionDir, ...key.split('/'));
    if (!isPlainInside(collectionDir, absolutePath, true)) {
      logDebug('stickers: skipped missing, linked, or non-file sticker', absolutePath);
      noteIssue(issues, collection, `sticker file missing or not a regular file: ${key}`);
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

/** Collect stickers from a root, sorted by collection then key. A caller passing `issues` also
 * gets the reason each folder, manifest or file was skipped; the model tool needs only the list. */
export function collectStickers(root: string, issues?: StickerIssue[]): StickerEntry[] {
  logDebug(`stickers: scan start; root=${root}`);
  const stickers: StickerEntry[] = [];
  for (const collection of listCollections(root, issues)) {
    stickers.push(...readCollection(root, collection, issues));
  }
  stickers.sort((a, b) => {
    const c = a.collection.localeCompare(b.collection);
    return c !== 0 ? c : a.key.localeCompare(b.key);
  });
  logDebug(`stickers: scan finished; total=${stickers.length}`);
  return stickers;
}
