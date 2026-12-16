/**
 * openclaw-sticker-manager — host logging bridge.
 *
 * Registration installs the host logger once. All modules report failures through these helpers.
 * Without a host logger (unit tests, direct calls) messages fall back to the console.
 */
import { truncate } from './validate.js';
let hostLogger;
/** Install the host logger. Called once during registration. */
export function setLogger(logger) {
    hostLogger = logger;
}
/** Flatten one value to a single bounded line so untrusted text cannot forge log entries. */
function text(part) {
    const raw = part instanceof Error ? `${part.name}: ${part.message}` : String(part);
    return truncate(raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(), 300);
}
function emit(level, parts) {
    const message = `sticker-manager: ${parts.map(text).join(' ')}`;
    const fn = hostLogger?.[level];
    if (fn) {
        fn(message);
    }
    else if (level === 'error') {
        console.error(message);
    }
    else if (level === 'warn') {
        console.warn(message);
    }
    else if (level === 'info') {
        console.log(message);
    }
}
export function logDebug(...parts) {
    emit('debug', parts);
}
export function logInfo(...parts) {
    emit('info', parts);
}
export function logWarn(...parts) {
    emit('warn', parts);
}
export function logError(...parts) {
    emit('error', parts);
}
