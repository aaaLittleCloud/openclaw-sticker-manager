import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { resolveConfig } from './src/config.js';
import { bootstrapManifests } from './src/stickers.js';
import { createStickerTool } from './src/tools.js';
import { setLogger, logInfo, logError } from './src/logger.js';
import type { AgentContextLike } from './src/permissions.js';

export default definePluginEntry({
  id: 'sticker-manager',
  name: 'StickerManager',
  description:
    'Lists sticker collections allowed for each agent with absolute paths and descriptions, so the model can send them quickly.',
  register(api) {
    setLogger(api.logger);
    try {
      // CLI metadata scans need no tools; skip registration in that mode.
      if (api.registrationMode === 'cli-metadata') return;

      // Static config snapshot: sticker files are managed on disk, not in plugin state.
      const config = resolveConfig(api.pluginConfig ?? {});

      // Bounded startup bootstrap: create a missing stickers.json for folders that already hold
      // images. Existing manifests are never overwritten; all failures are logged and swallowed.
      bootstrapManifests(config);

      // Factory form: the trusted toolContext supplies the agent id; model params never do.
      api.registerTool(
        ((toolContext: AgentContextLike) => createStickerTool(config, toolContext)) as never,
        { optional: false },
      );
      logInfo('registration complete; tool=sticker_list');
    } catch (error) {
      logError('registration failed; plugin stays dormant', error);
    }
  },
});
