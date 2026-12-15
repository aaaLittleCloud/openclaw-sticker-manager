# StickerManager

An [OpenClaw](https://docs.openclaw.ai) plugin that stores sticker collections in one configured directory and exposes each allowed agent only its granted collections through a single tool, with each sticker's **absolute path + description**. The model picks a sticker and sends it with its own `message` tool.

> [!NOTE]
> Chinese documentation: [README.CN-zh.md](README.CN-zh.md).

> The plugin never creates, copies, moves or deletes a sticker file. The only thing it may write is a missing `stickers.json` inside a collection folder that already contains images. You own the sticker files entirely.

---

## 1. What it does

- Registers one tool, `sticker_list`. Access is checked when the tool is created for an agent; an agent with no granted collections receives a clear denial on every call.
- All stickers live under one configured directory, `stickersDir`. Each subfolder is a collection (e.g. `work-reactions`); the collection name is the only grouping.
- Each collection has a `stickers.json` mapping file names to descriptions. At registration the plugin creates a missing `stickers.json` for any folder that already holds images, with each image mapped to an empty description. Existing manifests are never overwritten.
- Only collections that actually contain a usable image are advertised to the model. `agentCollections` in `openclaw.json` grants collection names to each agent. Unconfigured agents see nothing.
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

Put image/GIF files into collection folders. You can write `stickers.json` yourself for custom descriptions, or just drop images in: at startup the plugin creates a missing `stickers.json` for any folder that contains images, listing each image with an empty description (the file name becomes the description). A folder with no images gets no manifest and is not shown to the model.

For the auto-generated manifest, image extensions are `.gif .png .jpg .jpeg .webp .bmp .svg .avif .apng .ico`. For a hand-written `stickers.json`, any file type is accepted as long as it is listed and exists as a real file.

### 2.2 Write each collection's `stickers.json` (optional)

Keys are file names relative to the collection folder (`/` separators, no `..`); values are descriptions:

```json
{
  "1.gif": "Happy wave",
  "2.gif": { "description": "Thumbs up" },
  "nested/3.gif": "Nested sticker"
}
```

A plain string value is the description; an object value supplies it through `description`. Listed files that do not exist are skipped and reported in the log. The library is scanned once when the tool is created for an agent, so editing a manifest requires an OpenClaw restart to take effect.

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

openclaw plugins install npm-pack:./openclaw-sticker-manager-0.1.8.tgz --force --accept-capabilities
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

Config is read once at plugin registration, and the sticker library is scanned once when each agent's tool is created, so changes to `stickersDir`, `agentCollections`, `maxItems` or a `stickers.json` all require an OpenClaw restart. Manifest bootstrap also runs only at registration: a folder that gets its first images needs a restart to obtain an auto-generated `stickers.json`. Adding an image to a folder that already has a manifest has no effect until you add its name to that `stickers.json` (existing manifests are never auto-updated).

Built-in limits: 20 agents, 50 collections per agent, and a 1 MB `stickers.json` per collection. Entries beyond these limits are dropped with a warning in the log.

---

## 4. Model tools

| Tool | Purpose |
| --- | --- |
| `sticker_list` | Lists this agent's granted stickers with absolute paths, collections and descriptions. The tool schema names this agent's available collections (only those that actually contain an image) so the model can filter on the first call. `collection` for an exact collection match; `keywords` is a case-insensitive string array over description/file name — a sticker matches if **any** keyword matches, so the model can pass several synonyms at once. Collection names are not keyword matches. |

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
| debug | Every `sticker_list` call is traced step by step: start, filters, filtering, fallback, truncation; setup and the single library scan (authorization, scan complete, collection scan start/finish, manifest loading) happen when the tool is created. Middle steps log only their own values; agent and model are recorded once per call. Quiet by default — enable with `logging.level=debug` (or `OPENCLAW_LOG_LEVEL=debug`). |
| info | Major stages: config resolved at registration, manifest bootstrap complete, plugin registered, and each successful `sticker_list` call with shown/found/truncated counts. Written to the file log at the default `info` level. |
| warn | Invalid config value, unsafe collection or file name, unreadable or malformed `stickers.json`, missing/linked sticker file, sanitized filter, denied access. |
| error | `stickersDir` missing or not a directory, tool execution failure, registration failure. |

During unit tests and direct calls, where no host logger exists, messages go to the console.

---

## 7. Safety boundaries

- The plugin changes no config. It reads directories and resolves paths; the only file it may write is a missing `stickers.json` in a collection folder that already holds images, and it never overwrites an existing one.
- Symlinks are skipped and file names from `stickers.json` are validated, so no path can escape its collection folder.
- Descriptions and model filters are reduced to bounded single-line values.
- Access is fail-closed: without a trustworthy agentId or without granted collections, the tool refuses.
- Identity comes only from the host's toolContext; model parameters cannot forge an agent id or grant collections.

---

## License

MIT
