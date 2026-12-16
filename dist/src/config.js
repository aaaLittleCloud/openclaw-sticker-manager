/**
 * openclaw-sticker-manager — runtime config resolution.
 *
 * Config is injected by the host as api.pluginConfig. Sticker folders are discovered from each
 * agent's own workspace at tool creation; the plugin config only holds output limits.
 */
import { logInfo, logWarn } from './logger.js';
const DEFAULT_MAX_ITEMS = 100;
function clampInt(value, fallback, min, max) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
}
/** Resolve plugin config to a validated snapshot. Invalid values are dropped with a warning. */
export function resolveConfig(raw) {
    if (raw !== null && typeof raw !== 'object') {
        logWarn('config: expected an object; using defaults', raw);
    }
    const r = (raw && typeof raw === 'object' && !Array.isArray(raw))
        ? raw
        : {};
    const maxItems = clampInt(r.maxItems, DEFAULT_MAX_ITEMS, 1, 500);
    if (r.maxItems !== undefined
        && (typeof r.maxItems !== 'number' || !Number.isFinite(r.maxItems) || maxItems !== r.maxItems)) {
        logWarn('config: maxItems out of range or non-numeric; clamped to', maxItems, 'from', r.maxItems);
    }
    logInfo(`config: resolved; maxItems=${maxItems}`);
    return { maxItems };
}
