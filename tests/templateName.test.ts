import test from "node:test";
import assert from "node:assert/strict";

import {
  INVALID_TEMPLATE_NAME_MESSAGE,
  isValidTemplateName,
  validateTemplateName,
} from "../src/services/templateName.js";

test("validates allowed template names", () => {
  for (const name of ["weekly-report", "review_1", "ABC123", "a", "A-B_c-123"]) {
    assert.equal(isValidTemplateName(name), true, name);
    assert.doesNotThrow(() => validateTemplateName(name));
  }
});

test("rejects empty and unsafe template names", () => {
  for (const name of ["", " ", "foo bar", "foo.md", "../x", "中文", "a/b", "a\\b", ".", "name!"]) {
    assert.equal(isValidTemplateName(name), false, name);
    assert.throws(() => validateTemplateName(name), { message: INVALID_TEMPLATE_NAME_MESSAGE });
  }
});
