import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { resolveConfig } from './src/config.js';
import { createStickerTool } from './src/tools.js';
import { createStickerCommand } from './src/command.js';
import { setLogger, logInfo, logError } from './src/logger.js';

export default definePluginEntry({
  id: 'sticker-manager',
  name: 'StickerManager',
  description:
    "Lists sticker collections from each agent's own workspace with absolute paths and descriptions, so the model can send them quickly.",
  register(api) {
    setLogger(api.logger);
    try {
      // CLI metadata scans need no tools; skip registration in that mode.
      if (api.registrationMode === 'cli-metadata') return;

      // Static config snapshot: only the output limit is configured; sticker files live in each
      // agent's workspace and are discovered when that agent's tool is created.
      const config = resolveConfig(api.pluginConfig ?? {});

      // Factory form: the trusted toolContext supplies the agent id and workspace; model params
      // never decide identity or which folders are visible.
      api.registerTool(
        (toolContext) => createStickerTool(config, toolContext),
        { optional: false },
      );

      // Slash command: read-only status snapshot for the active agent's own workspace.
      api.registerCommand(createStickerCommand());
      logInfo('registration complete; tool=sticker_list command=/sticker');
    } catch (error) {
      logError('registration failed; plugin stays dormant', error);
    }
  },
});
