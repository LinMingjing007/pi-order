# /order Pi Extension 实现上下文

## 0. 仓库现状

- 当前仓库只有需求/规则文档：`todolist.md`、`target.md`、`demo.md`、`CONTEXT.md`、`tests/rule.md`，没有 `src/`、`package.json`、测试框架或现有实现。
- 用户明确要求本轮只构建实现上下文，**不要修改项目文件**；本文件和 `progress.md` 是本次任务指定输出。
- 本机 Pi 文档位于 Bun cache：`/home/lin/.bun/install/cache/@mariozechner/pi-coding-agent@0.52.10@@@1/`。

## 1. 需求与非目标确认

### 必做目标

实现一个 Pi Extension API 的轻量级 slash command 插件 `/order`，只管理 Prompt 模板，支持 4 个子命令：

1. `/order create <name>`
   - 创建 `<name>.md` 空模板文件。
   - 自动打开多行编辑器让用户填写内容。
   - 文件已存在则直接报错。
   - 空内容是有效模板。
   - 证据：`todolist.md:98-106`、`target.md:9-14`、`demo.md:7-18`。

2. `/order edit <name>`
   - 只编辑已存在模板。
   - 不存在则直接报错，不自动创建。
   - 证据：`todolist.md:108-115`、`target.md:15-19`、`CONTEXT.md:11`。

3. `/order send <name>`
   - 读取模板内容并**直接覆盖当前输入框内容**。
   - **不自动发送消息**。
   - 空模板应清空输入框。
   - 证据：`todolist.md:117-125`、`target.md:21-25`、`demo.md:43-53`、`CONTEXT.md:8,19`。

4. `/order list`
   - 扫描模板目录中的 `.md` 文件。
   - 只显示去掉 `.md` 后缀的模板名。
   - 按字母顺序排列。
   - 空目录显示“没有模板”。
   - 不弹选择器。
   - 证据：`todolist.md:127-133`、`target.md:27-32`、`CONTEXT.md:7,14-16`。

### 存储与命名规则

- 模板目录固定为 `~/.pi/orders/`，只用全局存储，不做项目级存储：`todolist.md:11`、`target.md:34-39`、`CONTEXT.md:6`。
- 文件名为 `<name>.md`，保持用户输入大小写和字符原样：`todolist.md:42-46`、`target.md:41-47`。
- 模板名只允许 `[A-Za-z0-9_-]+`，空字符串非法：`todolist.md:35-38`、`target.md:43`、`CONTEXT.md:13`。
- 模板名大小写严格区分：`todolist.md:13`、`target.md:44`、`CONTEXT.md:12`。
  - 风险：在大小写不敏感文件系统（例如部分 macOS/Windows 配置）上无法同时可靠保存 `Foo.md` 和 `foo.md`。如实现面向 Linux 环境可满足；如要求跨平台严格区分，需额外决策。
- 使用本地 Markdown 文件，模板文件只保存纯 Markdown 正文：`target.md:36,46`。
- 目录不存在时自动创建，相当于 `mkdir -p`：`todolist.md:48-53`、`CONTEXT.md:18`。

### 命令/错误规则

- `/order` 注册为一个 extension command，子命令由 `args` 解析。
- 识别 `create`、`edit`、`send`、`list`；未知子命令报错。
- 参数不足或多余参数直接报错：`todolist.md:90-96`、`target.md:49-54`、`CONTEXT.md:17`。
- 建议错误文案来自 `todolist.md:159-167`：
  - `参数错误`
  - `模板名非法，只允许字母、数字、-、_`
  - `模板已存在`
  - `模板不存在`
  - `没有模板`
  - `读取模板失败`
  - `保存模板失败`

### 明确非目标

- 不做 workflow engine、multi-agent、数据库、云同步、复杂 UI、高级自动化编排：`target.md:56-79`。
- 不做选择器式 list，`/order list` 只输出文本：`todolist.md:16`、`CONTEXT.md:7`。
- 不自动发送 `/order send` 的内容；只填到输入框等待用户手动发送：`todolist.md:15,124`、`demo.md:51-53`。
- 不需要引入额外 npm 依赖；Node built-ins 足够。

## 2. 推荐文件结构

由于当前仓库没有代码，推荐先采用可测试的多文件结构，保持 Pi 适配层薄、业务逻辑可单测：

```txt
package.json                 # 若仓库需要运行测试/类型检查，声明 type/module、vitest/typescript 等
src/
  index.ts                   # Pi extension 入口：export default function(pi: ExtensionAPI) { registerOrderCommand(pi) }
  commands/
    order.ts                 # /order 子命令解析与分发；只依赖 store + ctx.ui 适配
  services/
    templateName.ts          # validateTemplateName(name)
    templateStore.ts         # 路径、目录创建、create/read/write/list/exists
  adapters/
    piUi.ts                  # openEditor/save edited text、setEditorText、notify 封装；可选
  errors.ts                  # 可选：统一 OrderError code/message

tests/
  templateName.test.ts
  templateStore.test.ts
  order-command.test.ts
  rule.md                    # 已存在测试规则
```

如果最终要作为 Pi 自动发现插件安装，Pi 支持：

```txt
~/.pi/agent/extensions/order/index.ts
```

或项目内：

```txt
.pi/extensions/order/index.ts
```

证据：Pi 文档 `docs/extensions.md:106-117` 列出全局/项目本地 extension 路径；`docs/extensions.md:185-192` 展示目录式 extension 的 `index.ts` 入口；`docs/extensions.md:174` 说明 TypeScript 由 jiti 加载，不需要预编译即可运行。

## 3. Pi API 关键点

### 3.1 注册 slash command

Pi extension 入口是默认导出函数，接收 `ExtensionAPI`：

```ts
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

export default function (pi: ExtensionAPI) {
  pi.registerCommand("order", {
    description: "Manage local prompt templates",
    handler: async (args, ctx) => {
      // args 是 /order 后面的原始参数字符串，例如 "create weekly-report"
    },
  });
}
```

证据：
- `docs/extensions.md:151-171`：extension `export default function (pi: ExtensionAPI)`，可 `pi.registerCommand("name", ...)`。
- `docs/extensions.md:1016-1027`：`pi.registerCommand("stats", { handler: async (args, ctx) => ... })`。
- 类型定义 `dist/core/extensions/types.d.ts:634-638`：`RegisteredCommand.handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>`。
- 类型定义 `dist/core/extensions/types.d.ts:675-677`：`registerCommand(name, options)`。

### 3.2 打开多行编辑器

Pi 没有在已读文档中显示“打开任意文件路径到外部编辑器”的 API；可用的是 `ctx.ui.editor(title, prefill)` 多行编辑器，它返回用户提交后的字符串，取消时返回 `undefined`。

建议行为：

- `create`：
  1. 校验参数和模板名。
  2. `ensureDir()`。
  3. 如果存在则报 `模板已存在`。
  4. 创建空文件（满足“新建空 `.md` 文件/允许空模板”）。
  5. `const edited = await ctx.ui.editor(`编辑模板 ${name}`, "")`。
  6. 如果 `edited !== undefined`，写回文件；如果 `edited === undefined`，保留已创建的空模板并提示取消/已保留空模板（取消语义需求未明确，保留空文件最符合“create 创建空模板文件”）。

- `edit`：
  1. 校验参数和模板名。
  2. 检查存在，不存在报 `模板不存在`。
  3. 读取内容作为 prefill。
  4. `const edited = await ctx.ui.editor(`编辑模板 ${name}`, content)`。
  5. 如果 `edited !== undefined`，写回文件；如果取消则不修改。

注意：必须用 `edited === undefined` 判断取消，不能用 `if (edited)`，因为空字符串是合法保存内容。

证据：
- `docs/extensions.md:1568-1569`：`const text = await ctx.ui.editor("Edit:", "prefilled text")`。
- `examples/extensions/rpc-demo.ts:103-110`：`ctx.ui.editor("Edit some text", "Line 1\n...")` 后根据返回值通知。
- `examples/extensions/handoff.ts:127-132`：`ctx.ui.editor(...)`，`editedPrompt === undefined` 表示取消。
- 类型定义 `dist/core/extensions/types.d.ts:107-108`：`editor(title: string, prefill?: string): Promise<string | undefined>`。

### 3.3 填充当前输入框

`send` 应使用 `ctx.ui.setEditorText(content)`，这是“设置 core input editor 当前文本”的 API。不要用 `pi.sendUserMessage()`，因为它会触发一轮用户消息，违反“不自动发送”。

证据：
- `docs/extensions.md:1654-1656`：`ctx.ui.setEditorText("Prefill text")`、`ctx.ui.getEditorText()`。
- `examples/extensions/rpc-demo.ts:117-121`：`ctx.ui.setEditorText("This text was set...")` 后通知。
- `examples/extensions/handoff.ts:145-147`：设置 edited prompt 到主编辑器，提示用户提交。
- `examples/extensions/qna.ts:115-116`：`ctx.ui.setEditorText(result)` 后提示用户编辑并提交。
- 类型定义 `dist/core/extensions/types.d.ts:101-106`：`setEditorText(text: string)`、`getEditorText()`。

### 3.4 通知用户 / 输出错误信息

使用 `ctx.ui.notify(message, type)`；类型定义允许 `"info" | "warning" | "error"`。错误用 `"error"`，参数错误也可用 `"error"` 或 `"warning"`，普通成功/列表用 `"info"`。

证据：
- `docs/extensions.md:1571-1572`：`ctx.ui.notify("Done!", "info")`。
- 类型定义 `dist/core/extensions/types.d.ts:61-62`：`notify(message: string, type?: "info" | "warning" | "error")`。
- 多个示例使用 notify，例如 `examples/extensions/rpc-demo.ts:120-121`。

### 3.5 本地文件系统访问

- Pi extension 可使用 Node built-ins：`docs/extensions.md:147` 明确 `node:fs`、`node:path` 等可用。
- Extension 运行时有完整系统权限，需只写固定目录 `~/.pi/orders/`，避免路径穿越；模板名 regex 已足够避免 `/`、`.` 等。
- 推荐使用 `node:fs/promises`、`node:path`、`node:os`：
  - `path.join(os.homedir(), ".pi", "orders")`
  - `path.join(ordersDir, `${name}.md`)`
  - `fs.mkdir(dir, { recursive: true })`
  - `fs.writeFile(path, content, "utf8")`
  - create 可用 `fs.open(file, "wx")` 或先 `access` 再 `writeFile`；若使用先查再写存在竞争，轻量插件可接受，但 `open("wx")` 更严谨。

### 3.6 UI 可用性

Pi 文档说明非交互模式下应检查 `ctx.hasUI`：`docs/extensions.md:667-669`、`1854-1859`。本插件核心依赖 UI：

- `create`/`edit` 需要 `ctx.ui.editor`。
- `send` 需要 `ctx.ui.setEditorText`。
- `list`/错误需要 `ctx.ui.notify`。

建议在命令 handler 开始处：如果 `!ctx.hasUI`，用 `ctx.ui.notify("/order 需要交互式 UI", "error")` 后返回。文档也指出 RPC 模式下部分 UI 由客户端处理，实际 `ctx.hasUI` 在 RPC 为 true（`docs/extensions.md:669`）；只需避免 print/json 模式。

## 4. 推荐实现细节与风险

### 命令解析

`registerCommand("order")` 的 `args` 是 `/order` 后面的字符串。推荐简单解析：

```ts
const parts = args.trim().split(/\s+/).filter(Boolean);
const [sub, name, ...extra] = parts;
```

规则：

- `list`：必须只有一个 token：`["list"]`。
- `create/edit/send`：必须恰好两个 token：`[sub, name]`。
- 没有子命令、未知子命令、参数不足、多余参数都通知 `参数错误`。
- 模板名本身不允许空格，因此 split 即可；`weekly report` 应被判多余参数。

### 模板存储层建议 API

```ts
export const ORDER_DIR = path.join(os.homedir(), ".pi", "orders");
export function validateTemplateName(name: string): { ok: true } | { ok: false; message: string };
export function templatePath(name: string): string;
export async function ensureOrderDir(): Promise<void>;
export async function createTemplate(name: string): Promise<void>; // exclusive create empty file
export async function readTemplate(name: string): Promise<string>;
export async function writeTemplate(name: string, content: string): Promise<void>;
export async function templateExists(name: string): Promise<boolean>;
export async function listTemplates(): Promise<string[]>;
```

实现注意：

- `listTemplates()`：目录不存在时先创建或返回 `[]`；只包含 `entry.isFile()` 且 `entry.name.endsWith(".md")`；去掉最后 3 个字符；排序可用 `names.sort()`，满足基本 ASCII 字母序。若要中文 locale 不相关，因为合法模板名只含 ASCII。
- 不要把 `.md` 写入模板名校验；用户输入 `foo.md` 应非法（`.` 不允许）。
- `createTemplate` 若使用 `fs.writeFile(file, "", { flag: "wx" })` 可原子避免覆盖。
- 文件读写失败时捕获并映射为 `读取模板失败` 或 `保存模板失败`，但 `ENOENT` 应优先映射为 `模板不存在`。

### 编辑器取消语义

需求未明确用户在 create 打开编辑器后取消时是否删除空文件。建议：

- `create` 先创建空文件，取消则保留空模板。这符合 `todolist.md:63-64` 的“创建空 `.md` 文件/允许空文件作为有效模板”。
- `edit` 取消则保持原文件不变。
- 空字符串提交必须写入，不能当取消。

如产品方想让 create 取消删除新文件，这是未批准行为，应询问。

## 5. 测试/验证策略

测试要求来源：`todolist.md:171-204` 和 `tests/rule.md:1-63`。

### 单元测试

重点测试纯逻辑，避免依赖真实 `~/.pi/orders/`：

- `templateName`：
  - 合法：`weekly-report`、`review_1`、`ABC123`。
  - 非法：空字符串、空格、`foo bar`、`foo.md`、`../x`、`中文`、`a/b`。
- 路径拼接：使用 `path.join`，目录为 `<home>/.pi/orders`，文件为 `<name>.md`。
  - 为可测试性，`templateStore` 可接受可选 `baseDir`/`homeDir` 注入，生产默认 `os.homedir()`。
- 文件逻辑：
  - 自动创建目录。
  - create 已存在时报错。
  - read 不存在时报错。
  - write 允许空字符串。
  - list 只列 `.md` 文件，去后缀，排序。
  - 大小写：在 Linux temp dir 中 `Foo.md`、`foo.md` 都应列出；如 CI 文件系统不区分大小写需标注限制。

### 命令集成测试

用 fake `ctx`/`ui` 测 `order.ts`，不需要启动真实 Pi：

- fake `ctx.ui.editor`：记录 title/prefill，返回指定字符串或 `undefined`。
- fake `ctx.ui.setEditorText`：记录被设置内容。
- fake `ctx.ui.notify`：记录 message/type。
- 测试：
  - `create name` 创建文件并调用 editor；editor 返回文本后写入。
  - `create` 已存在通知 `模板已存在` 且不覆盖。
  - `edit name` 不存在通知 `模板不存在`。
  - `edit name` prefill 是文件原内容，返回空字符串会清空文件。
  - `send name` 调用 `setEditorText(content)`，不调用 `pi.sendUserMessage`（实现中不应引入/使用）。
  - `send` 空模板调用 `setEditorText("")`。
  - `list` 输出排序后的模板名；空目录通知 `没有模板`。
  - 参数不足、多余、未知子命令均通知 `参数错误`。

### 真实交互/E2E 验证

在 Pi 中加载 extension：

```bash
pi -e ./src/index.ts
```

或复制到自动发现目录后 `/reload`：

```txt
~/.pi/agent/extensions/order/index.ts
```

手工验证：

1. 删除或临时重命名 `~/.pi/orders/`（谨慎，不要误删用户数据）。
2. `/order list` → 提示 `没有模板`。
3. `/order create weekly-report` → 创建 `~/.pi/orders/weekly-report.md`，打开多行编辑器；保存 Markdown 后文件内容正确。
4. 再次 `/order create weekly-report` → `模板已存在`。
5. `/order edit weekly-report` → 编辑器 prefill 为原内容；保存后文件更新。
6. `/order send weekly-report` → 当前输入框被模板内容覆盖，且不会自动发送。
7. 创建空模板后 `/order send empty` → 输入框清空。
8. 创建 `A.md`、`a.md`（若文件系统支持）和其他 `.txt` 文件 → `/order list` 只显示 `.md` 模板名并排序。

## 6. 给 worker 的紧凑实现 meta-prompt

**目标**：在当前仓库实现 Pi Extension API 的轻量级 `/order` slash command 插件，支持 `create`、`edit`、`send`、`list`，使用本地 Markdown 文件 `~/.pi/orders/<name>.md` 存储，并补充可运行的单元/集成测试。

**上下文/证据**：
- 需求文件：`todolist.md:3` 定义 `/order` 插件和 4 个命令；`target.md:34-47` 定义本地 Markdown 存储、固定目录、命名规则、空模板；`CONTEXT.md:7-19` 定义 list 不弹选择器、send 只填输入框、不自动发送、大小写区分、多余参数报错；`tests/rule.md:34-63` 定义测试方式和验收标准。
- Pi API：extension 默认导出 `function(pi: ExtensionAPI)`；用 `pi.registerCommand("order", { handler(args, ctx) { ... } })` 注册命令（`docs/extensions.md:151-171`、`1016-1027`，类型定义 `types.d.ts:634-638,675-677`）。
- UI：用 `ctx.ui.editor(title, prefill)` 打开多行编辑器（返回 `string | undefined`，取消是 `undefined`）；用 `ctx.ui.setEditorText(content)` 覆盖主输入框；用 `ctx.ui.notify(message, "info"|"warning"|"error")` 输出提示（`docs/extensions.md:1568-1572,1654-1656`，类型定义 `types.d.ts:61-62,101-108`）。
- 文件系统：Pi extensions 可用 Node built-ins `node:fs`、`node:path`（`docs/extensions.md:147`）。

**成功标准**：
- `/order create <name>`：校验 `[A-Za-z0-9_-]+`，目录自动创建，已存在报 `模板已存在`，新建空 `.md`，打开 editor；editor 返回字符串（包括空字符串）时写回。
- `/order edit <name>`：只编辑存在模板，不存在报 `模板不存在`；取消不改文件，空字符串保存为空文件。
- `/order send <name>`：读取模板并 `ctx.ui.setEditorText(content)`；绝不调用 `pi.sendUserMessage`；空模板清空输入框。
- `/order list`：仅列 `.md` 文件去后缀，按字母序，空列表通知 `没有模板`，不使用 selector。
- 参数不足、多余、未知子命令都报 `参数错误`；非法名报 `模板名非法，只允许字母、数字、-、_`。
- 不引入数据库、云同步、workflow、multi-agent、复杂 UI。
- 测试覆盖模板名、路径/目录、文件读写、list 排序、大小写、命令分发、边界错误、send 不自动发送。

**硬约束**：
- 只实现 `/order` 相关功能。
- 模板目录固定为 `path.join(os.homedir(), ".pi", "orders")`；不要做项目级存储或配置项，除非为了测试注入 baseDir。
- 模板名必须严格匹配 `/^[A-Za-z0-9_-]+$/`，不允许 `.md`、路径分隔符或空格。
- `send` 只能填充输入框，不能自动提交消息。
- `list` 只能文本通知，不弹选择器。

**建议实现路径**：
1. 建立 `src/index.ts`、`src/commands/order.ts`、`src/services/templateName.ts`、`src/services/templateStore.ts`（可选 `src/adapters/piUi.ts`）。
2. 业务逻辑可测：store 支持可选 baseDir 注入；command handler 接收 store 或 factory，便于 fake ctx 测试。
3. 使用 `fs.mkdir(dir, { recursive: true })`；create 使用 `writeFile(file, "", { flag: "wx" })` 或等价原子方式。
4. 对 Pi editor 取消用 `edited === undefined` 判断；不要把空字符串当取消。
5. 统一错误映射和 notify 类型，错误用 `"error"`，正常列表/成功用 `"info"`。

**验证**：
- 运行项目测试（若尚无测试框架则添加最小 Vitest 配置并运行 `npm test` 或等价命令）。
- 手工 Pi 验证可用 `pi -e ./src/index.ts`，按本文件“真实交互/E2E 验证”步骤检查。

**停止/升级规则**：
- 如果发现 Pi API 没有 `ctx.ui.editor` 或 `ctx.ui.setEditorText`（与当前本机 0.52.10 文档/类型冲突），停止并报告版本差异。
- 如果要改变 create 取消后的行为（例如删除刚创建的空模板），先请求决策；当前推荐保留空模板。
- 如果要求在大小写不敏感文件系统上同时支持 `Foo`/`foo`，需升级决策，因为仅靠普通文件名无法保证。
