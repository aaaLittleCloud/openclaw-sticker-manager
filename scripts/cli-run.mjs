// Verification runner: calls the OpenClaw CLI with argv arrays, avoiding
// PowerShell's native-argument mangling. stdio inherit only.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const fnIdx = args.indexOf("--fn-file");
if (fnIdx !== -1) {
  const fnPath = args[fnIdx + 1];
  args.splice(fnIdx, 2, "--fn", readFileSync(fnPath, "utf8").replace(/\s+/g, " "));
}

const entry = path.resolve("node_modules/openclaw/openclaw.mjs");
const stateDir = process.env.OPENCLAW_STATE_DIR || path.resolve(".openclaw-state");
const configPath = process.env.OPENCLAW_CONFIG_PATH || path.join(stateDir, "openclaw.json");

const result = spawnSync(process.execPath, [entry, ...args], {
  stdio: "inherit",
  env: {
    ...process.env,
    OPENCLAW_STATE_DIR: stateDir,
    OPENCLAW_CONFIG_PATH: configPath,
    OPENCLAW_NO_RESPAWN: "1",
  },
  timeout: 120_000,
});
process.exit(result.status ?? 1);
