import { test, expect } from "bun:test";
import { runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  lintCodes,
  lintFunctionItem,
  lintRef,
  lintModuleAt,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("shallow-module flags a caller learning more than seven exports", () => {
  const items = Array.from({ length: 8 }, (_, i) =>
    lintFunctionItem(i, 0, true),
  );
  const references = items.map((it) => lintRef(1, null, it.id));
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "lib.ts"), lintModuleAt(1, "app.ts")],
    items,
    references,
  });
  expect(lintCodes(model)).toContain("shallow-module");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "shallow-module",
  );
  expect(d?.file).toBe("lib.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
  expect(d?.notes[0]).toBe("caller: app.ts");
});

test("shallow-module leaves exactly seven exports clean", () => {
  const items = Array.from({ length: 7 }, (_, i) =>
    lintFunctionItem(i, 0, true),
  );
  const references = items.map((it) => lintRef(1, null, it.id));
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "lib.ts"), lintModuleAt(1, "app.ts")],
    items,
    references,
  });
  expect(lintCodes(model)).not.toContain("shallow-module");
});

test("shallow-module ignores exports that are not exported", () => {
  const items = Array.from({ length: 8 }, (_, i) =>
    lintFunctionItem(i, 0, false),
  );
  const references = items.map((it) => lintRef(1, null, it.id));
  const model = makeLintTestModel({ items, references });
  expect(lintCodes(model)).not.toContain("shallow-module");
});

test("shallow-module leaves a narrow interface clean", () => {
  const items = Array.from({ length: 3 }, (_, i) =>
    lintFunctionItem(i, 0, true),
  );
  const references = items.map((it) => lintRef(1, null, it.id));
  const model = makeLintTestModel({ items, references });
  expect(lintCodes(model)).not.toContain("shallow-module");
});
