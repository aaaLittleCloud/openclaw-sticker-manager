/**
 * openclaw-sticker-manager — runtime config resolution.
 *
 * Config is injected by the host as api.pluginConfig. The plugin writes no files; the user owns
 * one configured directory of sticker collections and the per-agent collection grants.
 */
import os from 'node:os';
import path from 'node:path';
import { logInfo, logWarn } from './logger.js';
import { safeCollectionName } from './validate.js';

const DEFAULT_MAX_ITEMS = 200;
const MAX_AGENTS = 20;
const MAX_COLLECTIONS_PER_AGENT = 50;

/** Full resolved config (sticker files live on disk, not in state). */
export interface ResolvedConfig {
  /** Absolute path to the directory that contains one subfolder per collection. */
  stickersDir: string;
  /** agent id → collection folder names this agent may see. Empty by default. */
  agentCollections: Record<string, string[]>;
  maxItems: number;
}

/** Resolve a configured path: `~/...` is expanded, other values are resolved as-is. */
function resolvePath(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  let s = raw.trim();
  if (s === '') return fallback;
  if (s === '~' || s.startsWith('~/') || s.startsWith('~\\')) {
    s = path.join(os.homedir(), s.slice(2));
  }
  try {
    return path.resolve(s);
  } catch {
    logWarn('config: cannot resolve stickersDir; using default', raw);
    return fallback;
  }
}

/** Default root: $OPENCLAW_STATE_DIR/stickers, otherwise ~/.openclaw/stickers. */
function defaultStickersDir(): string {
  const env = typeof process.env.OPENCLAW_STATE_DIR === 'string'
    ? process.env.OPENCLAW_STATE_DIR.trim()
    : '';
  return path.resolve(env !== '' ? env : path.join(os.homedir(), '.openclaw'), 'stickers');
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Resolve plugin config to a validated snapshot. Invalid values are dropped with a warning. */
export function resolveConfig(raw: unknown): ResolvedConfig {
  if (raw !== null && typeof raw !== 'object') {
    logWarn('config: expected an object; using defaults', raw);
  }
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw))
    ? raw as Record<string, unknown>
    : {};

  // Agent ids are stored as data keys on a null-prototype map.
  const agentCollections: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  if (r.agentCollections !== undefined) {
    if (!r.agentCollections || typeof r.agentCollections !== 'object' || Array.isArray(r.agentCollections)) {
      logWarn('config: agentCollections must be an object; ignoring grants', r.agentCollections);
    } else {
      for (const [rawAgentId, rawNames] of Object.entries(r.agentCollections)) {
        const agentId = rawAgentId.trim();
        if (agentId === '' || !Array.isArray(rawNames)) {
          logWarn('config: skipped agentCollections entry with empty id or non-array value', rawAgentId);
          continue;
        }
        const seen = new Set<string>();
        const names: string[] = [];
        for (const item of rawNames) {
          if (typeof item !== 'string') {
            logWarn('config: skipped non-string collection name for agent', agentId, item);
            continue;
          }
          const name = safeCollectionName(item);
          if (!name) {
            logWarn('config: skipped unsafe collection name for agent', agentId, item);
            continue;
          }
          if (seen.has(name)) continue;
          seen.add(name);
          names.push(name);
          if (names.length >= MAX_COLLECTIONS_PER_AGENT) {
            logWarn('config: agent', agentId, 'exceeds', MAX_COLLECTIONS_PER_AGENT, 'collections; extras dropped');
            break;
          }
        }
        agentCollections[agentId] = names;
        if (Object.keys(agentCollections).length >= MAX_AGENTS) {
          logWarn('config: more than', MAX_AGENTS, 'agents configured; extras dropped');
          break;
        }
      }
    }
  }

  const maxItems = clampInt(r.maxItems, DEFAULT_MAX_ITEMS, 1, 500);
  if (r.maxItems !== undefined
      && (typeof r.maxItems !== 'number' || !Number.isFinite(r.maxItems) || maxItems !== r.maxItems)) {
    logWarn('config: maxItems out of range or non-numeric; clamped to', maxItems, 'from', r.maxItems);
  }

  const stickersDir = resolvePath(r.stickersDir, defaultStickersDir());
  logInfo(`config: resolved; stickersDir=${stickersDir} agents=${Object.keys(agentCollections).length} maxItems=${maxItems}`);
  return { stickersDir, agentCollections, maxItems };
}
