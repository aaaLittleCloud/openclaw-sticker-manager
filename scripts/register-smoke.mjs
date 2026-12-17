// Registration smoke: call register() with a mock api and invoke the single tool.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import entry from '../dist/index.js';

const tools = [];
const commands = [];
const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-smoke-'));
const root = path.join(workspaceDir, 'stickers');
fs.mkdirSync(path.join(root, 'daily'), { recursive: true });
fs.writeFileSync(path.join(root, 'daily', 'hi.gif'), '');
fs.writeFileSync(path.join(root, 'daily', 'stickers.json'), JSON.stringify({ 'hi.gif': 'Daily hi' }));

const api = {
  pluginConfig: {},
  registrationMode: 'full',
  on: () => {},
  registerTool: (tool) => {
    if (typeof tool === 'function') {
      const built = tool({ agentId: 'main', sessionKey: 'agent:main', workspaceDir });
      if (Array.isArray(built)) tools.push(...built);
      else if (built) tools.push(built);
    } else {
      tools.push(tool);
    }
  },
  registerCommand: (command) => { commands.push(command); },
};
entry.register(api);

// cli-metadata stage must not register tools or commands, or touch runtime.
let cliMetaOk = true;
try {
  entry.register({
    pluginConfig: {},
    registrationMode: 'cli-metadata',
    on: () => { throw new Error('hooks must not be registered in cli-metadata'); },
    registerTool: () => { throw new Error('tools must not be registered in cli-metadata'); },
    registerCommand: () => { throw new Error('commands must not be registered in cli-metadata'); },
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

// Fail-closed: a tool built without a workspace must deny access.
let denyOk = false;
try {
  let deniedTool;
  const denyApi = {
    pluginConfig: {},
    registrationMode: 'full',
    on: () => {},
    registerTool: (tool) => { deniedTool = typeof tool === 'function' ? tool({ agentId: 'main' }) : tool; },
    registerCommand: () => {},
  };
  entry.register(denyApi);
  const res = await deniedTool.execute('smoke-deny', {});
  denyOk = res?.details?.ok === false && /No sticker workspace/.test(res.content[0].text);
} catch (error) {
  console.error('DENY SMOKE: failed', error);
}
// The /sticker command must be registered and report counts for the current agent.
const cmd = commands[0];
const cmdConfig = { agents: { list: [{ id: 'main', workspace: workspaceDir }] } };
let commandOk = false;
try {
  const res = await cmd.handler({ agentId: 'main', config: cmdConfig, args: 'verbose' });
  commandOk = cmd.name === 'sticker'
    && /^StickerManager: 1 collections, 1 usable stickers\./.test(res.text)
    && /- daily: 1$/.test(res.text);
  console.log('/sticker preview:', res.text.replace(/\n/g, ' | '));
} catch (error) {
  console.error('COMMAND SMOKE: /sticker threw', error);
}

fs.rmSync(workspaceDir, { recursive: true, force: true });

if (toolsOk && toolOk && cliMetaOk && denyOk && commandOk) {
  console.log('SMOKE: PASS');
  process.exit(0);
} else {
  console.error('SMOKE: FAIL', { toolsOk, toolOk, cliMetaOk, denyOk, commandOk, names });
  process.exit(1);
}
