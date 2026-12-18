/**
 * openclaw-sticker-manager — host logging bridge.
 *
 * Registration installs the host logger once. All modules report failures through these helpers.
 * Without a host logger (unit tests, direct calls) messages fall back to the console.
 */
import { truncate } from './validate.js';

interface Logger {
  debug?: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string) => void;
}

let hostLogger: Logger | undefined;

/** Install the host logger. Called once during registration. */
export function setLogger(logger: Logger | undefined): void {
  hostLogger = logger;
}

/** Bound each value and the whole line so untrusted text cannot forge or flood log entries. */
function text(part: unknown): string {
  const raw = part instanceof Error ? `${part.name}: ${part.message}` : String(part);
  return truncate(raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim(), 160);
}

const MAX_LOG_LINE = 400;

function emit(level: 'debug' | 'info' | 'warn' | 'error', parts: unknown[]): void {
  const message = `sticker-manager: ${truncate(parts.map(text).join(' '), MAX_LOG_LINE)}`;
  const fn = hostLogger?.[level];
  if (fn) {
    fn(message);
  } else if (level === 'error') {
    console.error(message);
  } else if (level === 'warn') {
    console.warn(message);
  } else if (level === 'info') {
    console.log(message);
  }
}

export function logDebug(...parts: unknown[]): void {
  emit('debug', parts);
}

export function logInfo(...parts: unknown[]): void {
  emit('info', parts);
}

export function logWarn(...parts: unknown[]): void {
  emit('warn', parts);
}

export function logError(...parts: unknown[]): void {
  emit('error', parts);
}
