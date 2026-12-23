import { test, expect } from "bun:test";
import type { Item } from "../../../model/types.ts";
import { runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  LINT_TEST_ROOT,
  lintCodes,
  lintFunctionItem,
  lintRef,
  lintModuleAt,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("field-leak flags a field referenced from another module", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${LINT_TEST_ROOT}/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "box.ts"), lintModuleAt(1, "app.ts")],
    items: [field],
    references: [lintRef(1, null, 0)],
  });
  expect(lintCodes(model)).toContain("field-leak");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "field-leak",
  );
  expect(d?.message).toContain("value");
  expect(d?.column).toBe(1);
  expect(d?.notes.some((n) => n.includes("app.ts:1"))).toBe(true);
});

test("field-leak ignores a function referenced from another module", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "lib.ts"), lintModuleAt(1, "app.ts")],
    items: [lintFunctionItem(0, 0, true)],
    references: [lintRef(1, null, 0)],
  });
  expect(lintCodes(model)).not.toContain("field-leak");
});

test("field-leak ignores an excluded file", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${LINT_TEST_ROOT}/node_modules/pkg/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeLintTestModel({
    items: [field],
    references: [lintRef(1, null, 0)],
  });
  expect(lintCodes(model)).not.toContain("field-leak");
});

test("field-leak ignores a field used only inside its own module", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${LINT_TEST_ROOT}/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "box.ts")],
    items: [field],
    references: [lintRef(0, null, 0)],
  });
  expect(lintCodes(model)).not.toContain("field-leak");
});
