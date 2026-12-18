# StickerManager

一个 [OpenClaw](https://docs.openclaw.ai) 插件：从**每个 agent 自己的工作区**读取表情包合集，让模型通过一个工具就能看到每个表情包的**绝对路径 + 说明**，再由模型用自己的 `message` 工具发送。每个 agent 只能看到自己工作区里的表情包。

> 插件不会创建、复制、移动或删除任何表情包文件。唯一可能写入的是：当某个合集目录里已经有图片、但没有 `stickers.json` 时，插件会为它生成一个。表情包文件本身完全由你掌控。

## 1. 它做什么

- 注册一个工具 `sticker_list`；为 agent 创建工具时做权限检查，拿不到可用工作区的 agent 每次调用都会收到明确拒绝结果。
- 表情包放在 `<agent 工作区>/stickers/` 下，每个子目录是一个合集（如「工作吐槽」）；合集就是分组。每个 agent 的工作区由 OpenClaw 的可信工具上下文提供。
- 每个合集里有一个 `stickers.json`，记录文件名→说明的映射。创建工具时插件会为「已有图片但没有 `stickers.json`」的合集自动生成一个，把每张图片映射到空说明；已有的 `stickers.json` 不会被覆盖。
- 每条结果包含合集、说明、绝对路径。模型拿到路径后调用自己的 `message` 工具发送。

## 2. 你来准备文件

### 2.1 在每个 agent 的工作区里建 stickers 目录

在 OpenClaw 里找到该 agent 的工作区目录（也就是 OpenClaw 作为这个 agent 工作目录的那个目录）。在里面建一个 `stickers` 文件夹，再按合集建子文件夹：

```
<agent 工作区>/
├── stickers/
│   ├── 工作吐槽/
│   │   ├── stickers.json                <- 文件名 → 说明
│   │   ├── 1.gif
│   │   └── 2.gif
│   └── 日常/
│       ├── stickers.json
│       └── hi.gif
└── ... 该 agent 的其他文件
```

把图片 / GIF 放进合集目录。你可以自己写 `stickers.json` 来详细说明，也可以只放图片：插件会为含图片的目录生成缺失的 `stickers.json`，把每张图片映射到空说明（文件名会作为说明）。没有图片的目录不会生成清单，也不会展示给模型。

自动生成的清单只识别这些图片扩展名：`.gif .png .jpg .jpeg .webp .bmp .svg .avif .apng .ico`，而且只列出直接放在合集目录根下的图片。手写的 `stickers.json` 则任何文件类型都可以，只要在清单里且文件真实存在，子目录里的文件也可以。

每个 agent 只能看到自己 `<工作区>/stickers/` 里的内容。不同 agent 可以放完全不同的表情包，无需任何配置。

### 2.2 写每个合集的 `stickers.json`（可选）

键是相对合集目录的文件名（用 `/`，不能用 `..`），值是说明：

```json
{
  "1.gif": "开心挥手",
  "2.gif": { "description": "点赞" },
  "nested/3.gif": "嵌套目录里的表情"
}
```

值可以是字符串，也可以是带 `description` 的对象。列出了但文件不存在的条目会被跳过并记录日志。键可以指向子目录（如示例中的 `nested/3.gif`），但这类条目必须手写——自动补清单只会列出合集目录根下的图片。表情库在为该 agent 创建工具时扫描一次，因此修改 `stickers.json` 后需要重启 OpenClaw 才生效。

## 3. 安装与配置

需要 Node.js ≥ 24.16.0（<25）或 ≥ 26.1.0，OpenClaw ≥ 2026.11.5。

### 3.1 使用者（安装已发布包）

```bash
openclaw plugins install npm:openclaw-sticker-manager --accept-capabilities
openclaw plugins enable sticker-manager
openclaw plugins inspect sticker-manager --runtime --json   # status=loaded 表示安装成功
```

### 3.2 开发者（从源码）

> [!WARNING]
> 要安装打包产物，不要用源码链接。`--link .` 和 `plugins.load.paths` 会让 Gateway 在 sidecar 启动时报 `Plugin entry is outside its captured source package`。

```bash
npm install
npm run build
npm pack                       # -> openclaw-sticker-manager-<version>.tgz

openclaw plugins install npm-pack:./openclaw-sticker-manager-<version>.tgz --force --accept-capabilities
openclaw plugins enable sticker-manager
openclaw plugins inspect sticker-manager --runtime --json
```

然后编辑 `openclaw.json`。插件只有一个设置项（返回条数上限）：

```json5
{
  "plugins": {
    "entries": {
      "sticker-manager": {
        "enabled": true,
        "config": {
          // "maxItems": 100                          // 单次最多返回条数（1-500）
        }
      }
    }
  }
}
```

`config` 可以留空；`maxItems` 默认是 100。`stickers` 目录必须建在每个 agent 的 OpenClaw 工作区里——这个位置来自宿主，不来自这里的配置，模型也无法修改它。

配置在插件注册时读取一次，表情库在为每个 agent 创建工具时扫描一次，所以改 `maxItems` 或 `stickers.json` 后都需要重启 OpenClaw 才生效。清单补齐在创建工具时执行：一个目录第一次放入图片后，需要重启才会自动生成 `stickers.json`。往已有清单的目录里新增图片不会自动出现，需要你手动把文件名加进 `stickers.json`（已有清单不会被自动修改）。

内置上限：单个 `stickers.json` 最大 1MB。超限的清单会被跳过并在日志里告警。

## 4. 模型工具

| 工具 | 用途 |
| --- | --- |
| `sticker_list` | 列出该 agent 工作区表情包的绝对路径、合集和说明。工具 schema 只列出该 agent 真正含表情的合集名，模型第一次调用就能带上正确筛选。`collection` 精确筛选合集；`keywords` 是不区分大小写的字符串数组，按说明/文件名匹配。纯 ASCII 关键词按**完整词**匹配（因此 `a`、`f` 这类短词不会命中其他单词内部，避免 `any` 模式被放大到整个表情库）；匹配前会去掉文件扩展名，所以搜 `gif` 不会命中任何表情；含非 ASCII 字符的关键词（如中文）按子串匹配。关键词最多 20 个，由工具 schema 强制限制。`keywordMode=any`（默认）**任一**关键词命中即保留，适合一次传多个同义词；`keywordMode=all` 要求**所有**关键词都命中。合集名不作为关键词匹配。`page` 指定页码（从 1 开始）；其 schema 会说明每页多少条，以及不加关键词时整个表情库和各合集的页数，模型第一次调用就能选好页码，后续可换页。加关键词后页数会变，应以每次调用返回的页数为准。使用 `collection` 筛选时同样可以翻页。`page` 越界或非法时会被钳制到有效页，并在结果中说明。完全不带任何筛选（没有 `collection`、没有有效 `keywords`、也没有 `page`）的调用只返回少量示例，不会吐出整个表情库；显式传任意 `page` 才是浏览全部表情的入口。`keywords` 全为空也按同样方式处理。 |

典型用法：模型想发表情包时先调用 `sticker_list`，挑一个合适的说明，再把返回的绝对路径传给自己的 `message` 工具发送。每次最多返回 `maxItems` 条，并告知当前页码和总页数。工具 schema 会列出每个合集的页数，模型第一次调用就能带上 `page`，后续调用可换页；用 `collection` 筛选时同样可翻页。一旦列表里有合适的表情，就该停止翻页、直接发送该路径。不带任何筛选的裸调用只返回少量示例；想看更多就加筛选或传 `page`。结果会根据当前 `keywordMode` 告诉模型如何调整筛选：结果太多要收窄时可用 `collection` 或 `keywordMode=all`，`any` 模式下减少关键词（关键词越多 OR 匹配越宽），`all` 模式下增加关键词（关键词越多 AND 匹配越窄）；没匹配要放宽时，`any` 下补同义词，`all` 下减少关键词或改用 `any`。如果筛选条件没有匹配项，结果会展示一个确定性的样本（最多五条，先保证每个合集各一条）；如果表情库为空，结果会给出目录结构和 `stickers.json` 格式说明。

## 5. 状态命令

`/sticker` 是给用户用的只读状态命令，不经过模型。它报告当前 agent 工作区里含有效表情的合集数、有效表情总数；如果有条目被跳过，还会给出问题数量：

```
StickerManager: 2 collections, 4 usable stickers; 3 issues found.
Use /sticker verbose for the breakdown and issue details.
```

`/sticker verbose` 追加按合集的数量明细，以及每条被跳过条目的原因：

```
StickerManager: 2 collections, 4 usable stickers; 3 issues found.
- cat-meme: 3
- daily: 1
Issues:
- cat-meme: sticker file missing or not a regular file: missing.gif
- cat-meme: skipped unsafe file key: ../outside.gif
- cat-meme: skipped unsafe file key: a/../1.gif
```

问题包括：非法合集名、不可用的合集目录、`stickers.json` 缺失或无法读取、格式错误或超限、有图片却没有清单、不安全的文件键、表情文件缺失或为链接。verbose 最多列出 20 条，其余只提示数量。`stickers` 目录不存在属于正常情况，不算问题。

计数和 `sticker_list` 用的是同一套有效表情扫描。该命令不写任何文件。拿不到可信 agent 或无法解析工作区时，只返回一行拒绝提示；仅限授权用户使用。

## 6. 验证

```bash
npm run verify                          # 构建 + 单元测试
node scripts/register-smoke.mjs         # 校验注册出的工具与调用路径
```

## 7. 日志

所有日志通过 `api.logger` 写入宿主日志，统一以 `sticker-manager:` 开头，消息会标明涉及的 agent、工作区、合集、文件和具体值。每段值最多 160 字符、整行最多 400 字符，并去除控制字符，因此一条异常路径不会刷屏。工具层日志还会带上发起请求的模型 id（`agent=… model=<provider>/<modelId>`），取自宿主可信的 `activeModel` 元数据；宿主未提供时显示 `<unknown-model>`。插件不会向宿主抛异常：注册失败和工具执行错误都会被捕获、记录，并以工具结果返回。

级别设置的目标是日常使用只产生少量日志：启动时三条、每次成功调用一条。逐条扫描发现记在 debug 级别，并通过 `/sticker verbose` 呈现给用户，而不是写进日志。

| 级别 | 典型原因 |
| --- | --- |
| debug | 逐条扫描发现——不安全的合集名或文件名、符号链接或非目录文件夹、缺失或为链接的表情文件——以及每次 `sticker_list` / `/sticker` 调用的逐步记录。准备工作和唯一一次表情库扫描在创建工具时记录。默认不输出，用 `logging.level=debug`（或 `OPENCLAW_LOG_LEVEL=debug`）开启。 |
| info | 仅重要阶段：注册时配置解析完成、清单补齐完成、插件注册完成、每次 `sticker_list` 成功调用（含 shown/found/page/pages 计数）、每次 `/sticker` 成功调用（含合集数、表情数与问题数）。默认 `info` 级别即写入日志文件。 |
| warn | 低频、需要管理员处理的问题：配置值非法、`stickers.json` 无法读取或格式错误、过滤词被清洗、访问被拒绝、stickers 目录是文件或符号链接。 |
| error | 工具执行失败、插件注册失败。stickers 目录不存在属于「尚未配置」的正常状态，记在 debug 级别。 |

单元测试和直接调用没有宿主 logger 时，日志输出到控制台。

---

## 8. 安全边界

- 插件不改配置；除「为含图片的合集目录生成缺失的 `stickers.json`」外不写文件，且绝不覆盖已有清单。
- 跳过符号链接；`stickers.json` 里的文件名会校验，任何路径都不能逃出所属合集目录或 agent 工作区。
- 说明和模型传入的过滤词都会被压平为有长度上限的单行值。
- 权限 fail-closed：拿不到可信 agentId 或宿主提供的工作区，工具直接拒绝。
- 身份和工作区只来自宿主的 toolContext，模型参数无法伪造 agent id，也无法把工具指向别的工作区。

## License

MIT
