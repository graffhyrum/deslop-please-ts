import { test, expect } from "bun:test";
import type { Item } from "../../../model/types.ts";
import { formatDiagnostics, runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  LINT_TEST_ROOT,
  lintModuleAt,
  lintRef,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("runLints reports nothing for an empty model", () => {
  expect(runLints(makeLintTestModel(), DEFAULT_OPTIONS)).toEqual([]);
});

test("excluded vendor paths are not linted", () => {
  const model = makeLintTestModel({
    modules: [
      { id: 0, path: `${LINT_TEST_ROOT}/node_modules/pkg/big.ts`, lines: 500 },
    ],
  });
  expect(runLints(model, DEFAULT_OPTIONS)).toEqual([]);
});

test("options override the held-in-mind and line thresholds", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "big.ts", 12)],
  });
  expect(
    runLints(model, { ...DEFAULT_OPTIONS, maxLines: 10 }).map((d) => d.code),
  ).toContain("long-file");
});

test("diagnostics on the same file are sorted by line", () => {
  const field = (id: number, name: string, line: number): Item => ({
    id,
    kind: "field",
    name,
    owner: 0,
    parent: null,
    file: `${LINT_TEST_ROOT}/box.ts`,
    line,
    exported: false,
  });
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "box.ts"), lintModuleAt(1, "app.ts")],
    items: [field(0, "declaredLater", 9), field(1, "declaredFirst", 3)],
    references: [lintRef(1, null, 0), lintRef(1, null, 1)],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.length).toBe(2);
  expect(found.map((d) => d.line)).toEqual([3, 9]);
});

test("diagnostics on the same file and line are sorted by code", () => {
  const children = Array.from({ length: 8 }, (_, i) =>
    lintModuleAt(i + 1, `bucket/f${i}.ts`),
  );
  const model = makeLintTestModel({
    modules: [
      { id: 0, path: `${LINT_TEST_ROOT}/bucket`, lines: 301 },
      ...children,
    ],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.map((d) => d.code)).toEqual(["long-file", "wide-directory"]);
});

test("diagnostics are sorted by file then code", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(1, "z.ts", 301), lintModuleAt(0, "big.ts", 301)],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.length).toBe(2);
  expect(found[0]?.file).toBe("big.ts");
  expect(found[1]?.file).toBe("z.ts");
});

test("diagnostics on the same file sort a one-line gap before the code", () => {
  const field = (id: number, line: number): Item => ({
    id,
    kind: "field",
    name: `f${id}`,
    owner: 0,
    parent: null,
    file: `${LINT_TEST_ROOT}/box.ts`,
    line,
    exported: false,
  });
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "box.ts"), lintModuleAt(1, "app.ts")],
    items: [field(0, 4), field(1, 3)],
    references: [lintRef(1, null, 0), lintRef(1, null, 1)],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.map((d) => d.line)).toEqual([3, 4]);
});

test("formatDiagnostics renders rustc-style output", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "big.ts", 301)],
  });
  const text = formatDiagnostics(runLints(model, DEFAULT_OPTIONS));
  expect(text).toContain("error[long-file]:");
  expect(text).toContain("--> big.ts:1:1");
  expect(text).toContain("= note:");
});
