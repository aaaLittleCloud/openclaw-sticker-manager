/** Runtime config from the host's pluginConfig; only the output limit lives here. */
import { logInfo, logWarn } from './logger.js';

const DEFAULT_MAX_ITEMS = 100;

/** Full resolved config (sticker files live in each agent's workspace, not in plugin state). */
export interface ResolvedConfig {
  maxItems: number;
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

  const maxItems = clampInt(r.maxItems, DEFAULT_MAX_ITEMS, 1, 500);
  if (r.maxItems !== undefined
      && (typeof r.maxItems !== 'number' || !Number.isFinite(r.maxItems) || maxItems !== r.maxItems)) {
    logWarn('config: maxItems out of range or non-numeric; clamped to', maxItems, 'from', r.maxItems);
  }

  logInfo(`config: resolved; maxItems=${maxItems}`);
  return { maxItems };
}
