# /order worker handoff

## 实现摘要

已实现 Pi Extension `/order` 插件，范围限定为已批准的 `create`、`edit`、`send`、`list` 四个子命令。

核心行为：

- `/order create <name>`
  - 参数必须恰好为子命令 + 名称。
  - 模板名严格匹配 `[A-Za-z0-9_-]+`，大小写按原样保存。
  - 自动创建 `~/.pi/orders/`。
  - 使用独占写入创建空 `<name>.md`，已存在时报 `模板已存在`。
  - 打开 `ctx.ui.editor("编辑模板 <name>", "")`。
  - 用户保存后写回文件；取消时保留空模板并提示 `已保留空模板`。

- `/order edit <name>`
  - 必须已存在，否则报 `模板不存在`。
  - 读取原内容并打开 `ctx.ui.editor`。
  - 保存空字符串会清空模板；取消不改文件。

- `/order send <name>`
  - 读取模板内容并调用 `ctx.ui.setEditorText(content)`。
  - 不调用 `sendUserMessage`，不会自动发送。
  - 空模板会传入 `""`，即清空当前输入框。

- `/order list`
  - 自动创建/读取模板目录。
  - 只列出目录中的 `.md` 普通文件，去掉扩展名。
  - 使用默认字符串排序。
  - 空列表提示 `没有模板`。
  - 仅通过 `ctx.ui.notify` 输出文本，不弹选择器。

## 改变的文件

新增：

- `package.json`：最小 TypeScript/Node test 配置。
- `package-lock.json`：`npm install` 生成的锁文件。
- `tsconfig.json`：TypeScript 编译配置。
- `.gitignore`：忽略 `node_modules/`、`dist/`。
- `src/index.ts`：Pi extension 入口，注册 `/order` command。
- `src/commands/order.ts`：命令解析、分发、Pi UI 适配。
- `src/services/templateName.ts`：模板名校验。
- `src/services/templateStore.ts`：本地 Markdown 存储服务。
- `.pi/extensions/order/index.ts`：项目内 Pi extension 热加载入口。
- `tests/templateName.test.ts`：模板名校验单元测试。
- `tests/templateStore.test.ts`：路径、目录、文件读写、list、大小写测试。
- `tests/order-command.test.ts`：命令集成测试，使用 mock `ctx.ui`。

修改：

- `todolist.md`：勾选已完成实现和自动化测试项目；真实 Pi 交互测试保持未勾选。
- `progress.md`：记录实现进度、验证结果和未完成真实交互验证。

## 运行的命令及退出码

- `npm install`：退出码 0。
  - 安装 `typescript`、`@types/node`。
  - `added 3 packages`，`found 0 vulnerabilities`。

- `npm test`：退出码 0。
  - 实际执行：`npm run build && node --test dist/tests/*.test.js`。
  - TypeScript 编译通过。
  - Node test 结果：24 个测试全部通过。

- `npm run build`：退出码 0。
  - `tsc -p tsconfig.json` 编译通过。

- 最终复跑 `npm test`：退出码 0。
  - 24/24 tests passed。

## 验证证据

最终 `npm test` 关键结果：

```txt
1..24
# tests 24
# suites 0
# pass 24
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

覆盖点包括：

- 合法/非法模板名。
- 模板路径拼接和目录创建。
- 创建空模板、已存在不覆盖。
- 读取不存在模板报错。
- 写入和读取非空/空内容。
- list 只列 `.md` 且排序。
- 空目录返回空列表/命令提示 `没有模板`。
- 大小写区分（当前 Linux 文件系统通过）。
- `create` 打开 editor 并保存；取消保留空模板。
- `edit` 仅编辑已存在模板；取消不修改；空字符串保存为空文件。
- `send` 覆盖输入框且 mock 中无自动发送调用。
- 参数不足、多余、未知子命令报 `参数错误`。
- 非法模板名给出明确错误。

## 未完成项 / 风险

- 未执行真实 Pi 交互验证，因此 `todolist.md` 的“7.3 真实交互测试”和“第七步：真实 Pi 环境验证”保持未勾选。
- `.pi/extensions/order/index.ts` 使用项目内入口转发到 `src/index.ts`；Pi/jiti 通常支持 `.ts` 文件中 `.js` 后缀导入（Pi 示例也采用此模式），但仍建议在真实 Pi 环境加载一次确认。
- 模板名大小写区分依赖底层文件系统；当前自动测试环境为大小写敏感文件系统并已通过。如果运行在大小写不敏感文件系统上，`Foo`/`foo` 无法仅靠普通文件名可靠共存。
- `context.md` 和 `plan.md` 在仓库根目录不存在；本轮按用户提供的已批准范围和 `handoff/order-context.md` 执行。

## 推荐下一步

在真实 Pi 环境执行手工验收：加载 `.pi/extensions/order/index.ts` 或 `src/index.ts`，依次验证 `/order list`、`/order create <name>`、`/order edit <name>`、`/order send <name>`，确认 editor、输入框覆盖和通知行为符合预期。
