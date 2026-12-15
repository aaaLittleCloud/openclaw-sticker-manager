# StickerManager

An [OpenClaw](https://docs.openclaw.ai) plugin that stores sticker collections in one configured directory and exposes each allowed agent only its granted collections through a single tool, with each sticker's **absolute path + description**. The model picks a sticker and sends it with its own `message` tool.

> [!NOTE]
> Chinese documentation: [README.CN-zh.md](README.CN-zh.md).

> The plugin is **read-only** over your directories: it never creates, copies, moves or deletes a sticker file. You own the files entirely.

---

## 1. What it does

- Registers one tool, `sticker_list`. Access is checked on every call; an agent with no granted collections receives a clear denial.
- All stickers live under one configured directory, `stickersDir`. Each subfolder is a collection (e.g. `work-reactions`); the collection name is the only grouping.
- Each collection has a `stickers.json` mapping file names to descriptions.
- `agentCollections` in `openclaw.json` grants collection names to each agent. Unconfigured agents see nothing.
- Every result line carries collection, description and absolute path. The model passes the path to its `message` tool to send the sticker.

---

## 2. Preparing the files (all on you)

### 2.1 Create collections under the configured directory

```
D:/stickers/                         <- stickersDir
├── work-reactions/
│   ├── stickers.json                <- file name → description
│   ├── 1.gif
│   └── 2.gif
└── daily/
    ├── stickers.json
    └── hi.gif
```

Put image/GIF files into collection folders. Any file type is accepted as long as it is listed in `stickers.json` and exists as a real file; a description in `stickers.json` makes it clear to the model which sticker to send.

### 2.2 Write each collection's `stickers.json`

Keys are file names relative to the collection folder (`/` separators, no `..`); values are descriptions:

```json
{
  "1.gif": "Happy wave",
  "2.gif": { "description": "Thumbs up" },
  "nested/3.gif": "Nested sticker"
}
```

A plain string value is the description; an object value supplies it through `description`. Listed files that do not exist are skipped and reported in the log. Changes take effect immediately; no restart needed.

---

## 3. Install and authorize

Requires Node.js ≥ 24.16.0 (<25) or ≥ 26.1.0, and OpenClaw ≥ 2026.11.5.

### 3.1 Users (published package)

```bash
openclaw plugins install openclaw-sticker-manager --accept-capabilities
openclaw plugins enable sticker-manager
openclaw plugins inspect sticker-manager --runtime --json   # status=loaded means success
```

### 3.2 Developers (from source)

> [!WARNING]
> Install the packed artifact, not a source link. `--link .` and `plugins.load.paths` make the
> Gateway fail at sidecar startup with `Plugin entry is outside its captured source package`.

```bash
npm install
npm run build
npm pack                       # -> openclaw-sticker-manager-<version>.tgz

openclaw plugins install npm-pack:./openclaw-sticker-manager-0.1.7.tgz --force --accept-capabilities
openclaw plugins enable sticker-manager
openclaw plugins inspect sticker-manager --runtime --json
```

Then edit `openclaw.json`:

```json5
{
  "plugins": {
    "entries": {
      "sticker-manager": {
        "enabled": true,
        "config": {
          "stickersDir": "D:/stickers",              // absolute path to all collections
          "agentCollections": {                       // per-agent collection grants
            "main": ["work-reactions", "daily"],
            "other": ["daily"]
          },
          // "maxItems": 200                          // max stickers per call (1-500)
        }
      }
    }
  }
}
```

`stickersDir` defaults to `$OPENCLAW_STATE_DIR/stickers` (or `~/.openclaw/stickers`). `agentCollections` defaults to empty — nobody sees anything until you grant collections.

These settings can only be changed by you in `openclaw.json`; the model cannot escalate through tools.

Config is read once at plugin registration, so changes to `stickersDir`, `agentCollections` or `maxItems` require an OpenClaw restart. Files under `stickersDir` (images and `stickers.json`) are read on every call, so those changes take effect immediately.

Built-in limits: 20 agents, 50 collections per agent, and a 1 MB `stickers.json` per collection. Entries beyond these limits are dropped with a warning in the log.

---

## 4. Model tools

| Tool | Purpose |
| --- | --- |
| `sticker_list` | Lists this agent's granted stickers with absolute paths, collections and descriptions. The tool schema names this agent's available collections so the model can filter on the first call. `collection` for an exact collection match; `keywords` is a case-insensitive string array over description/collection/file name — a sticker matches if **any** keyword matches, so the model can pass several synonyms at once. |

Typical use: the model calls `sticker_list`, picks a suitable description, then calls its `message` tool with the returned absolute path to send the sticker. If filters match nothing, the result shows a sample of the agent's available stickers (still capped by `maxItems`) and tells the model to add more keywords or synonyms or use another valid collection; if the library is empty, it gives the folder layout and `stickers.json` format.

---

## 5. Verify

```bash
npm run verify                          # build + unit tests
node scripts/register-smoke.mjs         # verify the registered tool and its call path
```

---

## 6. Logging

All logs are written through `api.logger`, prefixed with `sticker-manager:`. Messages name the affected agent, collection, file and value. Tool-level lines also include the requesting model id (`agent=… model=<provider>/<modelId>`), taken from the host's trusted `activeModel` metadata; when the host does not provide it, `<unknown-model>` is shown. The plugin never throws at the host: registration failures and tool errors are caught, logged, and returned as a tool result.

Log levels:

| Level | Example reason |
| --- | --- |
| debug | Every `sticker_list` call is traced step by step: start, authorization, filters, scan, filtering, truncation, result; collection scan start/finish and manifest loading. Quiet by default — enable with `logging.level=debug` (or `OPENCLAW_LOG_LEVEL=debug`). |
| info | Major stages: config resolved at registration, plugin registered, and each successful `sticker_list` call with shown/found/truncated counts. Written to the file log at the default `info` level. |
| warn | Invalid config value, unsafe collection or file name, unreadable or malformed `stickers.json`, missing/linked sticker file, sanitized filter, denied access. |
| error | `stickersDir` missing or not a directory, tool execution failure, registration failure. |

During unit tests and direct calls, where no host logger exists, messages go to the console.

---

## 7. Safety boundaries

- The plugin writes no files and changes no config; it only reads directories and resolves paths.
- Symlinks are skipped and file names from `stickers.json` are validated, so no path can escape its collection folder.
- Descriptions and model filters are reduced to bounded single-line values.
- Access is fail-closed: without a trustworthy agentId or without granted collections, the tool refuses.
- Identity comes only from the host's toolContext; model parameters cannot forge an agent id or grant collections.

---

## License

MIT
