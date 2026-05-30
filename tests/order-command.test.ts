import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  getOrderArgumentCompletions,
  handleOrderCommand,
  NO_TEMPLATES_MESSAGE,
  PARAMETER_ERROR_MESSAGE,
  type NotifyType,
  type OrderCommandContext,
} from "../src/commands/order.js";
import { INVALID_TEMPLATE_NAME_MESSAGE } from "../src/services/templateName.js";
import { TemplateStore, TEMPLATE_EXISTS_MESSAGE, TEMPLATE_NOT_FOUND_MESSAGE } from "../src/services/templateStore.js";

interface NotifyCall {
  message: string;
  type?: NotifyType;
}

interface FakeContext extends OrderCommandContext {
  editorCalls: Array<{ title: string; prefill?: string }>;
  inputCalls: Array<{ title: string; placeholder?: string }>;
  notifyCalls: NotifyCall[];
  selectCalls: Array<{ title: string; items: string[] }>;
  setEditorTextCalls: string[];
  sendUserMessageCalls: string[];
  sendUserMessage: (text: string) => never;
}

function createFakeContext(editorResult?: string, inputResult?: string, selectResult?: string): FakeContext {
  const ctx: FakeContext = {
    hasUI: true,
    editorCalls: [],
    inputCalls: [],
    notifyCalls: [],
    selectCalls: [],
    setEditorTextCalls: [],
    sendUserMessageCalls: [],
    sendUserMessage: (text: string) => {
      ctx.sendUserMessageCalls.push(text);
      throw new Error("sendUserMessage must not be called by /order");
    },
    ui: {
      editor: async (title, prefill) => {
        ctx.editorCalls.push({ title, prefill });
        return editorResult;
      },
      input: async (title, placeholder) => {
        ctx.inputCalls.push({ title, placeholder });
        return inputResult;
      },
      ...(selectResult !== undefined
        ? {
            select: async (title: string, items: string[]) => {
              ctx.selectCalls.push({ title, items });
              return selectResult;
            },
          }
        : {}),
      setEditorText: async (text) => {
        ctx.setEditorTextCalls.push(text);
      },
      notify: async (message, type) => {
        ctx.notifyCalls.push({ message, type });
      },
    },
  };
  return ctx;
}

async function withCommandStore(run: (store: TemplateStore, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "pi-order-command-"));
  try {
    await run(new TemplateStore(dir), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function runCommand(args: string, store: TemplateStore, ctx = createFakeContext()): Promise<FakeContext> {
  await handleOrderCommand(args, ctx, { store });
  return ctx;
}

test("create creates an empty file, asks for description, opens editor, and saves returned text", async () => {
  await withCommandStore(async (store) => {
    const ctx = createFakeContext("# Template\ncontent", "周报模板");
    await runCommand("create weekly-report", store, ctx);

    assert.deepEqual(ctx.inputCalls, [{ title: "描述模板 weekly-report\n当前描述：（无）", placeholder: "可留空" }]);
    assert.deepEqual(ctx.editorCalls, [{ title: "编辑模板 weekly-report", prefill: "" }]);
    assert.equal(await store.getDescription("weekly-report"), "周报模板");
    assert.equal(await store.readTemplate("weekly-report"), "# Template\ncontent");
  });
});

test("create cancellation keeps empty template and notifies user", async () => {
  await withCommandStore(async (store) => {
    const ctx = createFakeContext(undefined);
    await runCommand("create empty", store, ctx);

    assert.equal(await store.readTemplate("empty"), "");
    assert.deepEqual(ctx.inputCalls, [{ title: "描述模板 empty\n当前描述：（无）", placeholder: "可留空" }]);
    assert.deepEqual(ctx.notifyCalls, [{ message: "已保留空模板", type: "info" }]);
  });
});

test("create rejects an existing template and does not ask for description or open editor", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("dup");
    await store.writeTemplate("dup", "original");
    const ctx = createFakeContext("new", "new desc");
    await runCommand("create dup", store, ctx);

    assert.deepEqual(ctx.inputCalls, []);
    assert.deepEqual(ctx.editorCalls, []);
    assert.equal(await store.readTemplate("dup"), "original");
    assert.deepEqual(ctx.notifyCalls, [{ message: TEMPLATE_EXISTS_MESSAGE, type: "error" }]);
  });
});

test("edit asks for description, opens an existing template with current content, and saves empty string", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "old content");
    await store.setDescription("draft", "旧描述");
    const ctx = createFakeContext("", "新描述");
    await runCommand("edit draft", store, ctx);

    assert.deepEqual(ctx.inputCalls, [{ title: "描述模板 draft\n当前描述：旧描述", placeholder: "旧描述" }]);
    assert.deepEqual(ctx.editorCalls, [{ title: "编辑模板 draft", prefill: "old content" }]);
    assert.equal(await store.getDescription("draft"), "新描述");
    assert.equal(await store.readTemplate("draft"), "");
  });
});

test("edit rejects a missing template", async () => {
  await withCommandStore(async (store) => {
    const ctx = await runCommand("edit missing", store, createFakeContext("new", "desc"));

    assert.deepEqual(ctx.inputCalls, []);
    assert.deepEqual(ctx.editorCalls, []);
    assert.deepEqual(ctx.notifyCalls, [{ message: TEMPLATE_NOT_FOUND_MESSAGE, type: "error" }]);
  });
});

test("edit cancellation leaves existing content unchanged", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "keep me");
    await runCommand("edit draft", store, createFakeContext(undefined));

    assert.equal(await store.readTemplate("draft"), "keep me");
  });
});

test("edit with --clear clears template text without opening content editor", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "delete me");
    await store.setDescription("draft", "旧描述");
    const ctx = createFakeContext("should not be used", "保留描述");
    await runCommand("edit draft --clear", store, ctx);

    assert.deepEqual(ctx.inputCalls, [{ title: "描述模板 draft\n当前描述：旧描述", placeholder: "旧描述" }]);
    assert.deepEqual(ctx.editorCalls, []);
    assert.equal(await store.getDescription("draft"), "保留描述");
    assert.equal(await store.readTemplate("draft"), "");
    assert.deepEqual(ctx.notifyCalls, [{ message: "已清空模板 draft", type: "info" }]);
  });
});

test("edit can clear template text from the edit flow without changing description", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "delete me");
    await store.setDescription("draft", "保留描述");
    const ctx = createFakeContext("should not be used", undefined, "清空正文");
    await runCommand("edit draft", store, ctx);

    assert.deepEqual(ctx.inputCalls, [{ title: "描述模板 draft\n当前描述：保留描述", placeholder: "保留描述" }]);
    assert.deepEqual(ctx.selectCalls, [{ title: "编辑模板 draft 的正文", items: ["编辑正文", "清空正文"] }]);
    assert.deepEqual(ctx.editorCalls, []);
    assert.equal(await store.getDescription("draft"), "保留描述");
    assert.equal(await store.readTemplate("draft"), "");
    assert.deepEqual(ctx.notifyCalls, [{ message: "已清空模板 draft", type: "info" }]);
  });
});

test("edit flow opens content editor when choosing edit text", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "old content");
    const ctx = createFakeContext("new content", undefined, "编辑正文");
    await runCommand("edit draft", store, ctx);

    assert.deepEqual(ctx.selectCalls, [{ title: "编辑模板 draft 的正文", items: ["编辑正文", "清空正文"] }]);
    assert.deepEqual(ctx.editorCalls, [{ title: "编辑模板 draft", prefill: "old content" }]);
    assert.equal(await store.readTemplate("draft"), "new content");
  });
});

test("blank description from edit clears the stored description", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("draft");
    await store.setDescription("draft", "旧描述");
    await runCommand("edit draft", store, createFakeContext(undefined, ""));

    assert.equal(await store.getDescription("draft"), "");
  });
});

test("send overwrites editor text and does not auto-send", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("msg");
    await store.writeTemplate("msg", "hello from template");
    const ctx = await runCommand("send msg", store);

    assert.deepEqual(ctx.setEditorTextCalls, ["hello from template"]);
    assert.deepEqual(ctx.sendUserMessageCalls, []);
    assert.deepEqual(ctx.inputCalls, []);
    assert.deepEqual(ctx.notifyCalls, []);
  });
});

test("send of an empty template clears editor text", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("empty");
    const ctx = await runCommand("send empty", store);

    assert.deepEqual(ctx.setEditorTextCalls, [""]);
  });
});

test("send rejects a missing template", async () => {
  await withCommandStore(async (store) => {
    const ctx = await runCommand("send missing", store);

    assert.deepEqual(ctx.setEditorTextCalls, []);
    assert.deepEqual(ctx.notifyCalls, [{ message: TEMPLATE_NOT_FOUND_MESSAGE, type: "error" }]);
  });
});

test("remove deletes an existing template and its description", async () => {
  await withCommandStore(async (store) => {
    await store.createTemplate("old");
    await store.writeTemplate("old", "content");
    await store.setDescription("old", "旧模板");
    const ctx = await runCommand("remove old", store);

    assert.equal(await store.exists("old"), false);
    assert.equal(await store.getDescription("old"), "");
    assert.deepEqual(ctx.notifyCalls, [{ message: "已删除模板 old", type: "info" }]);
  });
});

test("remove rejects a missing template", async () => {
  await withCommandStore(async (store) => {
    const ctx = await runCommand("remove missing", store);

    assert.deepEqual(ctx.notifyCalls, [{ message: TEMPLATE_NOT_FOUND_MESSAGE, type: "error" }]);
  });
});

test("list outputs sorted template names only", async () => {
  await withCommandStore(async (store, dir) => {
    await store.ensureDir();
    await writeFile(path.join(dir, "b.md"), "", "utf8");
    await writeFile(path.join(dir, "A.md"), "", "utf8");
    await writeFile(path.join(dir, "ignore.txt"), "", "utf8");
    const ctx = await runCommand("list", store);

    assert.deepEqual(ctx.notifyCalls, [{ message: "A\nb", type: "info" }]);
  });
});

test("list reports no templates for an empty directory", async () => {
  await withCommandStore(async (store) => {
    const ctx = await runCommand("list", store);

    assert.deepEqual(ctx.notifyCalls, [{ message: NO_TEMPLATES_MESSAGE, type: "info" }]);
  });
});

test("parameter errors are reported for missing, extra, and unknown arguments", async () => {
  await withCommandStore(async (store) => {
    for (const args of [
      "",
      "create",
      "edit",
      "send",
      "remove",
      "list extra",
      "create a b",
      "edit a b",
      "send a b",
      "remove a b",
      "unknown a",
    ]) {
      const ctx = await runCommand(args, store);
      assert.deepEqual(ctx.notifyCalls, [{ message: PARAMETER_ERROR_MESSAGE, type: "error" }], args);
    }
  });
});

test("invalid template names are reported clearly", async () => {
  await withCommandStore(async (store) => {
    for (const args of ["create bad.name", "edit bad.name", "send bad.name", "remove bad.name"]) {
      const ctx = await runCommand(args, store);

      assert.deepEqual(ctx.notifyCalls, [{ message: INVALID_TEMPLATE_NAME_MESSAGE, type: "error" }], args);
      assert.deepEqual(ctx.inputCalls, [], args);
      assert.deepEqual(ctx.editorCalls, [], args);
      assert.deepEqual(ctx.setEditorTextCalls, [], args);
    }
  });
});

test("autocompletion suggests subcommands", async () => {
  await withCommandStore(async (store) => {
    assert.deepEqual(await getOrderArgumentCompletions("", store), [
      { value: "create", label: "create", description: "创建新模板：/order create <name>" },
      { value: "edit", label: "edit", description: "编辑已有模板：/order edit <name>（可加 --clear 清空正文）" },
      { value: "send", label: "send", description: "填入模板内容：/order send <name>" },
      { value: "remove", label: "remove", description: "删除模板：/order remove <name>" },
      { value: "list", label: "list", description: "列出模板：/order list" },
    ]);

    assert.deepEqual(await getOrderArgumentCompletions("e", store), [
      { value: "edit", label: "edit", description: "编辑已有模板：/order edit <name>（可加 --clear 清空正文）" },
    ]);
  });
});

test("autocompletion suggests existing template names for edit, send, and remove", async () => {
  await withCommandStore(async (store, dir) => {
    await store.createTemplate("weekly-report");
    await store.createTemplate("review_note");
    await writeFile(
      path.join(dir, "descriptions.json"),
      JSON.stringify({ "weekly-report": "生成周报", review_note: "代码审查备注" }),
      "utf8",
    );

    assert.deepEqual(await getOrderArgumentCompletions("send week", store), [
      { value: "send weekly-report", label: "weekly-report", description: "生成周报" },
    ]);
    assert.deepEqual(await getOrderArgumentCompletions("edit VIEW", store), [
      { value: "edit review_note", label: "review_note", description: "代码审查备注" },
    ]);
    assert.deepEqual(await getOrderArgumentCompletions("edit review --clear", store), [
      { value: "edit review_note --clear", label: "review_note", description: "一键清空模板正文" },
    ]);
    assert.deepEqual(await getOrderArgumentCompletions("remove week", store), [
      { value: "remove weekly-report", label: "weekly-report", description: "生成周报" },
    ]);
    assert.equal(await getOrderArgumentCompletions("create week", store), null);
    assert.equal(await getOrderArgumentCompletions("send weekly extra", store), null);
  });
});

test("extension entry registers the /order command with eager autocomplete provider", async () => {
  const { default: registerOrderExtension } = await import("../src/index.js");
  const registered: Array<{
    name: string;
    description?: string;
    argumentHint?: string;
    getArgumentCompletions?: unknown;
    handler: unknown;
  }> = [];
  let sessionStartHandler: ((_event: unknown, ctx: { ui?: { addAutocompleteProvider?: (factory: unknown) => void } }) => void) | undefined;

  registerOrderExtension({
    registerCommand: (name, options) => {
      registered.push({
        name,
        description: options.description,
        argumentHint: options.argumentHint,
        getArgumentCompletions: options.getArgumentCompletions,
        handler: options.handler,
      });
    },
    on: (event, handler) => {
      if (event === "session_start") {
        sessionStartHandler = handler;
      }
    },
  });

  assert.equal(registered.length, 1);
  assert.equal(registered[0]?.name, "order");
  assert.equal(registered[0]?.description, "Manage local prompt templates");
  assert.equal(registered[0]?.argumentHint, "create|edit|send|remove|list");
  assert.equal(typeof registered[0]?.getArgumentCompletions, "function");
  assert.equal(typeof registered[0]?.handler, "function");
  assert.equal(typeof sessionStartHandler, "function");

  let providerFactory: unknown;
  sessionStartHandler?.({}, { ui: { addAutocompleteProvider: (factory) => (providerFactory = factory) } });
  assert.equal(typeof providerFactory, "function");
});

test("commands requiring UI stop when UI is unavailable", async () => {
  await withCommandStore(async (store) => {
    const ctx = createFakeContext("text");
    ctx.hasUI = false;
    await runCommand("list", store, ctx);

    assert.deepEqual(ctx.notifyCalls, [{ message: "/order 需要交互式 UI", type: "error" }]);
  });
});
