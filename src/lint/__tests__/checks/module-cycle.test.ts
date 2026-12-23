import { test, expect } from "bun:test";
import { runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  lintCodes,
  lintImportEdge,
  lintModuleAt,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("module-cycle flags a two-file import cycle", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    imports: [lintImportEdge(0, 1), lintImportEdge(1, 0)],
  });
  expect(lintCodes(model)).toContain("module-cycle");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "module-cycle",
  );
  expect(d?.file).toBe("a.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
  expect(d?.notes[0]).toBe("cycle: a.ts -> b.ts -> a.ts");
});

test("module-cycle names every module in a three-file cycle", () => {
  const model = makeLintTestModel({
    modules: [
      lintModuleAt(0, "a.ts"),
      lintModuleAt(1, "b.ts"),
      lintModuleAt(2, "c.ts"),
    ],
    imports: [lintImportEdge(0, 1), lintImportEdge(1, 2), lintImportEdge(2, 0)],
  });
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "module-cycle",
  );
  expect(d?.notes[0]).toBe("cycle: a.ts -> b.ts -> c.ts -> a.ts");
});

test("module-cycle records one cycle when the same edge is imported twice", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts")],
    imports: [lintImportEdge(0, 0), lintImportEdge(0, 0)],
  });
  const found = runLints(model, DEFAULT_OPTIONS).filter(
    (x) => x.code === "module-cycle",
  );
  expect(found.length).toBe(1);
  expect(found[0]?.file).toBe("a.ts");
});

test("module-cycle ignores type-only imports", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    imports: [lintImportEdge(0, 1, true), lintImportEdge(1, 0, true)],
  });
  expect(lintCodes(model)).not.toContain("module-cycle");
});

test("module-cycle flags a self import", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts")],
    imports: [lintImportEdge(0, 0)],
  });
  expect(lintCodes(model)).toContain("module-cycle");
});

test("module-cycle leaves an acyclic graph clean", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    imports: [lintImportEdge(0, 1)],
  });
  expect(lintCodes(model)).not.toContain("module-cycle");
});
