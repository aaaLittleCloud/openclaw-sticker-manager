/**
 * openclaw-sticker-manager — agent identity and workspace resolution (fail-closed).
 *
 * Tool identity and workspace always come from the host's trusted toolContext, never from model
 * parameters. Each agent can only see the stickers folder inside its own workspace.
 */
import path from 'node:path';

/** Minimal context: identity and workspace for the gate, model metadata for diagnostics. */
export interface AgentContextLike {
  agentId?: string;
  sessionKey?: string;
  workspaceDir?: string;
  activeModel?: { provider?: string; modelId?: string; modelRef?: string };
}

/** Folder name, inside the agent workspace, that holds the collection folders. */
export const STICKERS_FOLDER = 'stickers';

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

/** Access decision: the absolute stickers root inside this agent's workspace. */
interface AccessDecision {
  allowed: boolean;
  agentId?: string;
  /** Absolute path to <workspaceDir>/stickers, present only when access is allowed. */
  root?: string;
}

/**
 * Fail-closed gate: a trustworthy agentId and a non-empty host-supplied workspace are required.
 * The root is derived only from trusted context; a model cannot point the tool at another folder.
 */
export function authorizeTool(ctx: AgentContextLike): AccessDecision {
  const agentId = resolveAgentIdStrict(ctx);
  if (!agentId) return { allowed: false };
  const workspace = typeof ctx.workspaceDir === 'string' ? ctx.workspaceDir.trim() : '';
  if (workspace === '') return { allowed: false, agentId };
  const root = path.resolve(workspace, STICKERS_FOLDER);
  return { allowed: true, agentId, root };
}
