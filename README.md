# StickerManager

An [OpenClaw](https://docs.openclaw.ai) plugin that reads sticker collections from **each agent's own workspace** and exposes them through a single tool, with each sticker's **absolute path + description**. The model picks a sticker and sends it with its own `message` tool. An agent can only see stickers inside its own workspace.

> [!NOTE]
> Chinese documentation: [README.CN-zh.md](README.CN-zh.md).

> The plugin never creates, copies, moves or deletes a sticker file. The only thing it may write is a missing `stickers.json` inside a collection folder that already contains images. You own the sticker files entirely.

---

## 1. What it does

- Registers one tool, `sticker_list`. Access is checked when the tool is created for an agent; an agent without a usable workspace receives a clear denial on every call.
- Stickers live under `<agent workspace>/stickers/`. Each subfolder is a collection (e.g. `work-reactions`); the collection name is the only grouping. Each agent's workspace is supplied by OpenClaw's trusted tool context.
- Each collection has a `stickers.json` mapping file names to descriptions. At tool creation the plugin creates a missing `stickers.json` for any folder that already holds images, with each image mapped to an empty description. Existing manifests are never overwritten.
- Every result line carries collection, description and absolute path. The model passes the path to its `message` tool to send the sticker.

---

## 2. Preparing the files (all on you)

### 2.1 Create the stickers folder in each agent's workspace

Find the agent's workspace directory in OpenClaw (it is the directory OpenClaw uses as that agent's working directory). Create a `stickers` folder in it, then one subfolder per collection:

```
<agent workspace>/
├── stickers/
│   ├── work-reactions/
│   │   ├── stickers.json                <- file name → description
│   │   ├── 1.gif
│   │   └── 2.gif
│   └── daily/
│       ├── stickers.json
│       └── hi.gif
└── ... other agent files
```

Put image/GIF files into collection folders. You can write `stickers.json` yourself for custom descriptions, or just drop images in: the plugin creates a missing `stickers.json` for any folder that contains images, listing each image with an empty description (the file name becomes the description). A folder with no images gets no manifest and is not shown to the model.

For the auto-generated manifest, image extensions are `.gif .png .jpg .jpeg .webp .bmp .svg .avif .apng .ico`, and only images directly inside the collection folder are listed. For a hand-written `stickers.json`, any file type is accepted as long as it is listed and exists as a real file, including files in subfolders.

Each agent sees only its own `<workspace>/stickers/`. Different agents can keep completely different sticker sets without any configuration.

### 2.2 Write each collection's `stickers.json` (optional)

Keys are file names relative to the collection folder (`/` separators, no `..`); values are descriptions:

```json
{
  "1.gif": "Happy wave",
  "2.gif": { "description": "Thumbs up" },
  "nested/3.gif": "Nested sticker"
}
```

A plain string value is the description; an object value supplies it through `description`. Listed files that do not exist are skipped and reported in the log. Keys may point into subfolders (as in the `nested/3.gif` example), but those entries must be written by hand — automatic manifest generation only lists images directly in the collection folder. The library is scanned once when the tool is created for an agent, so editing a manifest requires an OpenClaw restart to take effect.

---

## 3. Install and configure

Requires Node.js ≥ 24.16.0 (<25) or ≥ 26.1.0, and OpenClaw ≥ 2026.11.5.

### 3.1 Users (published package)

```bash
openclaw plugins install npm:openclaw-sticker-manager --accept-capabilities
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

openclaw plugins install npm-pack:./openclaw-sticker-manager-<version>.tgz --force --accept-capabilities
openclaw plugins enable sticker-manager
openclaw plugins inspect sticker-manager --runtime --json
```

Then edit `openclaw.json`. The only plugin setting is the output limit:

```json5
{
  "plugins": {
    "entries": {
      "sticker-manager": {
        "enabled": true,
        "config": {
          // "maxItems": 100                          // max stickers per call (1-500)
        }
      }
    }
  }
}
```

`config` may be left empty; `maxItems` defaults to 100. The `stickers` folder must exist inside each agent's OpenClaw workspace — that location comes from the host, not from this config, and the model cannot change it.

Config is read once at plugin registration, and the sticker library is scanned once when each agent's tool is created, so changing `maxItems` or a `stickers.json` requires an OpenClaw restart. Manifest bootstrap also runs at tool creation: a folder that gets its first images needs a restart to obtain an auto-generated `stickers.json`. Adding an image to a folder that already has a manifest has no effect until you add its name to that `stickers.json` (existing manifests are never auto-updated).

Built-in limit: a 1 MB `stickers.json` per collection. Oversized manifests are skipped with a warning in the log.

---

## 4. Model tools

| Tool | Purpose |
| --- | --- |
| `sticker_list` | Lists this agent's workspace stickers with absolute paths, collections and descriptions. The tool schema names this agent's available collections (only those that actually contain a sticker) so the model can filter on the first call. `collection` for an exact collection match; `keywords` is a case-insensitive string array over description/file name. ASCII keywords match whole words only (so a short token like `a` or `f` cannot match inside another word and widen an `any` search); file extensions are stripped before matching, so searching `gif` matches nothing; keywords containing non-ASCII letters (e.g. Chinese) match as substrings. A maximum of 20 keywords is enforced by the tool schema. `keywordMode=any` (default) keeps a sticker matching **any** keyword — pass several synonyms at once; `keywordMode=all` requires **every** keyword to match. Collection names are not keyword matches. `page` selects a result page (1-based); its schema states how many stickers fit per page and the page count of the whole library and of each collection (without keywords), so the model can pick a page on the first call and change it later. Adding keywords changes those counts, so the reported page count of each call is authoritative. Paging also applies inside a single `collection` filter. An out-of-range or invalid `page` is clamped to a valid one and the result explains the correction. A call with no filters at all (no `collection`, no usable `keywords` and no `page`) returns a bounded sample instead of the whole library; passing any `page` is the opt-in to browse every sticker. Supplying `keywords` that are all empty is treated the same way. |

Typical use: the model calls `sticker_list`, picks a suitable description, then calls its `message` tool with the returned absolute path to send the sticker. Each call returns at most `maxItems` stickers and reports the page number and total pages. The tool schema lists each collection's page count, so the model can set `page` on the first call and use a different page on later calls; paging applies within a `collection` filter too. As soon as a listed sticker fits, it should stop paging and send that path. A bare call with no filters returns a small sample; the model should add filters or set `page` to see more. The result tells the model how to adjust filters under the current `keywordMode`: to narrow a long list, use `collection` or `keywordMode=all`, and under `any` drop keywords (more keywords widen an OR match) while under `all` add keywords (more keywords narrow an AND match); to widen an empty match, add synonyms under `any` or drop keywords / switch to `any` under `all`. If filters match nothing, the result shows a deterministic sample of up to five stickers (one per collection first); if the library is empty, it gives the folder layout and `stickers.json` format.

---

## 5. Status command

`/sticker` is a read-only report for the user; it bypasses the model. It shows the current agent's usable collection count and usable sticker count, plus the number of skipped entries when any exist:

```
StickerManager: 2 collections, 4 usable stickers; 3 issues found.
Use /sticker verbose for the breakdown and issue details.
```

`/sticker verbose` adds per-collection counts and the reason each entry was skipped:

```
StickerManager: 2 collections, 4 usable stickers; 3 issues found.
- cat-meme: 3
- daily: 1
Issues:
- cat-meme: sticker file missing or not a regular file: missing.gif
- cat-meme: skipped unsafe file key: ../outside.gif
- cat-meme: skipped unsafe file key: a/../1.gif
```

Issues cover invalid collection names, unusable collection folders, missing, unreadable, malformed or oversized `stickers.json`, images without a manifest, unsafe file keys and missing or linked sticker files. Verbose caps the list at 20 and notes the remainder. A missing `stickers` folder is normal and is not reported as an issue.

Counts come from the same usable-sticker scan as `sticker_list`. The command writes nothing. Without a trusted agent or a resolvable workspace it returns one denial line; only authorized senders can run it.

---

## 6. Verify

```bash
npm run verify                          # build + unit tests
node scripts/register-smoke.mjs         # verify the registered tool and its call path
```

---

## 7. Logging

All logs are written through `api.logger`, prefixed with `sticker-manager:`. Each value is capped at 160 characters and each line at 400, and control characters are stripped, so one bad path cannot flood the log. Messages name the affected agent, workspace, collection, file and value. Tool-level lines also include the requesting model id (`agent=… model=<provider>/<modelId>`), taken from the host's trusted `activeModel` metadata; when the host does not provide it, `<unknown-model>` is shown. The plugin never throws at the host: registration failures and tool errors are caught, logged, and returned as a tool result.

Log levels are chosen so normal use produces only a few lines: three at startup and one per successful call. Per-entry scan findings are debug-level and are reported to users through `/sticker verbose` instead of the log.

| Level | Example reason |
| --- | --- |
| debug | Per-entry scan findings — unsafe collection or file name, symlink/non-directory folder, missing or linked sticker file — plus the step-by-step trace of every `sticker_list` call (start, filters, filtering, no-match sample, paging) and `/sticker` call. Setup and the single library scan happen when the tool is created. Quiet by default — enable with `logging.level=debug` (or `OPENCLAW_LOG_LEVEL=debug`). |
| info | Major stages only: config resolved at registration, manifest bootstrap complete, plugin registered, each successful `sticker_list` call with shown/found/page/pages counts, and each successful `/sticker` call with collection/sticker/issue counts. Written to the file log at the default `info` level. |
| warn | Low-frequency problems needing administrator attention: invalid config value, unreadable or malformed `stickers.json`, sanitized filter, denied access, stickers folder that is a file or a symlink. |
| error | Tool execution failure, registration failure. A missing stickers folder is an expected unconfigured state logged at debug. |

During unit tests and direct calls, where no host logger exists, messages go to the console.

---

## 8. Safety boundaries

- The plugin changes no config. It reads directories and resolves paths; the only file it may write is a missing `stickers.json` in a collection folder that already holds images, and it never overwrites an existing one.
- Symlinks are skipped and file names from `stickers.json` are validated, so no path can escape its collection folder or the agent's workspace.
- Descriptions and model filters are reduced to bounded single-line values.
- Access is fail-closed: without a trustworthy agentId or without a host-supplied workspace, the tool refuses.
- Identity and workspace come only from the host's toolContext; model parameters cannot forge an agent id or point the tool at another workspace.

---

## License

MIT
