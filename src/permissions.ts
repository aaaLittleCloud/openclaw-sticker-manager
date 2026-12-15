/**
 * openclaw-sticker-manager — agent identity and per-agent collection grants (fail-closed).
 *
 * Tool identity always comes from the host's trusted toolContext, never from model parameters.
 * The collection grants come from the user-managed config; a model cannot edit them through tools.
 */
import type { ResolvedConfig } from './config.js';

/** Minimal context: identity for the gate and model metadata for diagnostics. */
export interface AgentContextLike {
  agentId?: string;
  sessionKey?: string;
  activeModel?: { provider?: string; modelId?: string; modelRef?: string };
}

/** One-line model label from host-supplied metadata; only for diagnostics, never access control. */
export function describeModel(ctx: AgentContextLike): string {
  const model = ctx.activeModel;
  if (!model) return '<unknown-model>';
  if (model.provider && model.modelId) return `${model.provider}/${model.modelId}`;
  if (model.modelRef) return model.modelRef;
  if (model.modelId) return model.modelId;
  if (model.provider) return model.provider;
  return '<unknown-model>';
}

/** Resolve the agent id from explicit agentId or an `agent:` session key; no default fallback. */
function resolveAgentIdStrict(ctx: AgentContextLike): string | undefined {
  if (typeof ctx.agentId === 'string' && ctx.agentId.trim() !== '') return ctx.agentId.trim();
  const sk = ctx.sessionKey;
  if (typeof sk === 'string' && sk.startsWith('agent:')) {
    const id = sk.slice('agent:'.length).split(':')[0].trim();
    if (id !== '') return id;
  }
  return undefined;
}

/** Access decision: which collection folders this agent may see. Empty means no access. */
export interface CollectionDecision {
  allowed: boolean;
  agentId?: string;
  collections: string[];
}

/** Fail-closed gate: a trustworthy agentId plus at least one configured collection is required. */
export function authorizeTool(ctx: AgentContextLike, config: ResolvedConfig): CollectionDecision {
  const agentId = resolveAgentIdStrict(ctx);
  if (!agentId) return { allowed: false, collections: [] };
  const collections = Object.prototype.hasOwnProperty.call(config.agentCollections, agentId)
    ? config.agentCollections[agentId]
    : [];
  return { allowed: collections.length > 0, agentId, collections };
}
