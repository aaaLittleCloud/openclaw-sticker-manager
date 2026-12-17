/**
 * openclaw-sticker-manager — read-only /sticker status command.
 *
 * Reports the active agent's sticker library: usable collection count and usable sticker count.
 * `verbose` adds a per-collection breakdown. This command bypasses the LLM, so identity comes from
 * the host-resolved command context, never from command arguments. It is strictly read-only: no
 * manifest bootstrap and no file writes; the tool performs those when an agent's tool is created.
 */
import path from 'node:path';
import type { OpenClawConfig } from 'openclaw/plugin-sdk/core';
import { resolveAgentWorkspaceDir } from 'openclaw/plugin-sdk/agent-runtime';
import { collectStickers } from './stickers.js';
import { logDebug, logInfo, logWarn, logError } from './logger.js';
import { truncate } from './validate.js';

/** Fields the handler needs; a host PluginCommandContext satisfies this shape. */
export interface StickerCommandContextLike {
  agentId?: string;
  config?: OpenClawConfig;
  args?: string;
}

/** Folder name, inside the agent workspace, that holds the collection folders. */
const STICKERS_FOLDER = 'stickers';

/** Resolve a trusted agent id from the host-provided value; no fallback and no argument parsing. */
function readAgentId(ctx: StickerCommandContextLike): string {
  return typeof ctx.agentId === 'string' ? ctx.agentId.trim() : '';
}

/** True only when the argument list contains `verbose` as a whole token (case-insensitive). */
function wantsVerbose(args: string | undefined): boolean {
  if (typeof args !== 'string') return false;
  const tokens = truncate(args, 200).toLowerCase().split(/\s+/);
  return tokens.includes('verbose');
}

/** Bounded, single-line collection label for safe display. */
function cleanLabel(value: string): string {
  return truncate(value.replace(/[\u0000-\u001f\u007f|]/g, ' ').replace(/\s+/g, ' ').trim(), 120);
}

/** Resolve the absolute stickers root for an agent via the host's own workspace resolver. */
export function resolveStickerRoot(agentId: string, config: OpenClawConfig | undefined): string | undefined {
  if (agentId === '' || !config) return undefined;
  try {
    // The host computes tool workspaces with this same resolver, so command and tool agree.
    const workspace = resolveAgentWorkspaceDir(config, agentId).trim();
    if (workspace === '') return undefined;
    return path.resolve(workspace, STICKERS_FOLDER);
  } catch (error) {
    logWarn('command: workspace resolution failed', agentId, error);
    return undefined;
  }
}

/**
 * Command definition. Handler returns a text reply and never throws: every failure is logged and
 * returned as a bounded status message.
 */
export function createStickerCommand() {
  return {
    name: 'sticker',
    description:
      'Show this agent sticker library status: usable collection count and usable sticker count. Add "verbose" for a per-collection count breakdown.',
    acceptsArgs: true,
    requireAuth: true,
    async handler(ctx: StickerCommandContextLike): Promise<{ text: string }> {
      const agentId = readAgentId(ctx);
      const verbose = wantsVerbose(ctx.args);
      try {
        logDebug(`command: /sticker start; agent=${agentId || '<unknown>'} verbose=${verbose}`);
        const root = resolveStickerRoot(agentId, ctx.config);
        if (!root) {
          logWarn(`command: /sticker access denied; agent=${agentId || '<unknown>'}`);
          return {
            text: 'StickerManager: no usable sticker workspace is available for this agent.',
          };
        }

        const stickers = collectStickers(root);
        const perCollection = new Map<string, number>();
        for (const sticker of stickers) {
          perCollection.set(sticker.collection, (perCollection.get(sticker.collection) ?? 0) + 1);
        }
        const collectionCount = perCollection.size;
        logDebug(`command: /sticker scan complete; collections=${collectionCount} stickers=${stickers.length}`);

        const header = `StickerManager: ${collectionCount} collections, ${stickers.length} usable stickers.`;
        const lines = [header];
        if (verbose) {
          const sorted = [...perCollection.entries()].sort((a, b) => a[0].localeCompare(b[0]));
          if (sorted.length === 0) {
            lines.push('No collections with usable stickers.');
          } else {
            for (const [collection, count] of sorted) {
              lines.push(`- ${cleanLabel(collection)}: ${count}`);
            }
          }
        } else {
          lines.push('Use /sticker verbose for a per-collection count breakdown.');
        }

        logInfo(`command: /sticker succeeded; agent=${agentId} collections=${collectionCount} stickers=${stickers.length} verbose=${verbose}`);
        return { text: lines.join('\n') };
      } catch (error) {
        logError(`command: /sticker failed; agent=${agentId || '<unknown>'}`, error);
        return { text: 'StickerManager: status check failed.' };
      }
    },
  };
}
