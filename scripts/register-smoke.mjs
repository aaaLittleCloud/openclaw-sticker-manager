// Registration smoke: call register() with a mock api and invoke the single tool.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import entry from '../dist/index.js';

const tools = [];
const stickersDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-smoke-'));
fs.mkdirSync(path.join(stickersDir, 'daily'), { recursive: true });
fs.writeFileSync(path.join(stickersDir, 'daily', 'hi.gif'), '');
fs.writeFileSync(path.join(stickersDir, 'daily', 'stickers.json'), JSON.stringify({ 'hi.gif': 'Daily hi' }));

const api = {
  pluginConfig: { stickersDir, agentCollections: { main: ['daily'] } },
  registrationMode: 'full',
  on: () => {},
  registerTool: (tool) => {
    if (typeof tool === 'function') {
      const built = tool({ agentId: 'main', sessionKey: 'agent:main' });
      if (Array.isArray(built)) tools.push(...built);
      else if (built) tools.push(built);
    } else {
      tools.push(tool);
    }
  },
};
entry.register(api);

// cli-metadata stage must not register tools or touch runtime.
let cliMetaOk = true;
try {
  entry.register({
    pluginConfig: {},
    registrationMode: 'cli-metadata',
    on: () => { throw new Error('hooks must not be registered in cli-metadata'); },
    registerTool: () => { throw new Error('tools must not be registered in cli-metadata'); },
    runtime: {},
  });
} catch (error) {
  console.error('CLI-METADATA SMOKE: register threw', error);
  cliMetaOk = false;
}

const names = tools.map((t) => t.name);
const toolsOk = names.length === 1 && names[0] === 'sticker_list';
let toolOk = false;
try {
  const res = await tools[0].execute('smoke', {});
  toolOk = res?.details?.ok === true && res.content[0].text.includes('path=');
  console.log('sticker_list preview:', res?.content?.[0]?.text?.slice(0, 220));
} catch (error) {
  console.error('RUNTIME SMOKE: sticker_list threw', error);
}
fs.rmSync(stickersDir, { recursive: true, force: true });

if (toolsOk && toolOk && cliMetaOk) {
  console.log('SMOKE: PASS');
  process.exit(0);
} else {
  console.error('SMOKE: FAIL', { toolsOk, toolOk, cliMetaOk, names });
  process.exit(1);
}
