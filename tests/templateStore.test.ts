import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { INVALID_TEMPLATE_NAME_MESSAGE } from "../src/services/templateName.js";
import {
  TemplateStore,
  TEMPLATE_EXISTS_MESSAGE,
  TEMPLATE_NOT_FOUND_MESSAGE,
} from "../src/services/templateStore.js";

async function withStore(run: (store: TemplateStore, dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), "pi-order-store-"));
  try {
    await run(new TemplateStore(dir), dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("builds order directory and template paths", async () => {
  await withStore(async (store, dir) => {
    assert.equal(store.getOrderDir(), dir);
    assert.equal(store.getTemplatePath("Weekly"), path.join(dir, "Weekly.md"));
  });
});

test("creates directory and empty template file", async () => {
  await withStore(async (store) => {
    await store.createTemplate("empty");
    assert.equal(await readFile(store.getTemplatePath("empty"), "utf8"), "");
    assert.equal(await store.exists("empty"), true);
  });
});

test("rejects invalid names before building paths", async () => {
  await withStore(async (store) => {
    assert.throws(() => store.getTemplatePath("../bad"), { message: INVALID_TEMPLATE_NAME_MESSAGE });
    await assert.rejects(() => store.createTemplate("bad.name"), { message: INVALID_TEMPLATE_NAME_MESSAGE });
    await assert.rejects(() => store.readTemplate("bad/name"), { message: INVALID_TEMPLATE_NAME_MESSAGE });
    await assert.rejects(() => store.writeTemplate("", "content"), { message: INVALID_TEMPLATE_NAME_MESSAGE });
  });
});

test("create rejects existing template without overwriting it", async () => {
  await withStore(async (store) => {
    await store.createTemplate("exists");
    await store.writeTemplate("exists", "original");
    await assert.rejects(() => store.createTemplate("exists"), { message: TEMPLATE_EXISTS_MESSAGE });
    assert.equal(await store.readTemplate("exists"), "original");
  });
});

test("read rejects missing template", async () => {
  await withStore(async (store) => {
    await assert.rejects(() => store.readTemplate("missing"), { message: TEMPLATE_NOT_FOUND_MESSAGE });
  });
});

test("writes and reads content including empty string", async () => {
  await withStore(async (store) => {
    await store.createTemplate("draft");
    await store.writeTemplate("draft", "# Hello\nbody");
    assert.equal(await store.readTemplate("draft"), "# Hello\nbody");
    await store.writeTemplate("draft", "");
    assert.equal(await store.readTemplate("draft"), "");
  });
});

test("removes a template and its optional description", async () => {
  await withStore(async (store) => {
    await store.createTemplate("old");
    await store.setDescription("old", "旧模板");

    await store.removeTemplate("old");

    assert.equal(await store.exists("old"), false);
    assert.equal(await store.getDescription("old"), "");
    await assert.rejects(() => store.removeTemplate("old"), { message: TEMPLATE_NOT_FOUND_MESSAGE });
  });
});

test("lists only markdown templates sorted by name", async () => {
  await withStore(async (store, dir) => {
    await store.ensureDir();
    await writeFile(path.join(dir, "b.md"), "b", "utf8");
    await writeFile(path.join(dir, "A.md"), "A", "utf8");
    await writeFile(path.join(dir, "a.md"), "a", "utf8");
    await writeFile(path.join(dir, "ignore.txt"), "x", "utf8");
    await writeFile(path.join(dir, "also.md.bak"), "x", "utf8");

    assert.deepEqual(await store.listTemplates(), ["A", "a", "b"]);
  });
});

test("reads optional template descriptions from descriptions.json", async () => {
  await withStore(async (store, dir) => {
    await store.ensureDir();
    assert.equal(store.getDescriptionsPath(), path.join(dir, "descriptions.json"));
    assert.deepEqual(await store.readDescriptions(), {});

    await writeFile(path.join(dir, "descriptions.json"), JSON.stringify({ a: "模板 A", b: 123 }), "utf8");
    assert.deepEqual(await store.readDescriptions(), { a: "模板 A" });
  });
});

test("sets, trims, and clears template descriptions", async () => {
  await withStore(async (store) => {
    await store.setDescription("a", "  模板 A  ");
    assert.equal(await store.getDescription("a"), "模板 A");

    await store.setDescription("a", "");
    assert.equal(await store.getDescription("a"), "");
    assert.deepEqual(await store.readDescriptions(), {});
  });
});

test("list creates missing directory and returns empty array", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "pi-order-store-root-"));
  const dir = path.join(root, "missing", "orders");
  try {
    const store = new TemplateStore(dir);
    assert.deepEqual(await store.listTemplates(), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("distinguishes case on case-sensitive file systems", async () => {
  await withStore(async (store) => {
    await store.createTemplate("Foo");
    try {
      await store.createTemplate("foo");
    } catch (error) {
      if (error instanceof Error && error.message === TEMPLATE_EXISTS_MESSAGE) {
        test.skip("current file system is case-insensitive");
        return;
      }
      throw error;
    }
    assert.deepEqual(await store.listTemplates(), ["Foo", "foo"]);
  });
});
