import { test, expect } from "bun:test";
import { runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  lintCodes,
  lintModuleAt,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("wide-directory flags a directory with eight direct children", () => {
  const modules = Array.from({ length: 8 }, (_, i) =>
    lintModuleAt(i, `bucket/f${i}.ts`),
  );
  const model = makeLintTestModel({ modules });
  expect(lintCodes(model)).toContain("wide-directory");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "wide-directory",
  );
  expect(d?.file).toBe("bucket");
  expect(d?.column).toBe(1);
  expect(d?.notes.some((n) => n.includes("children:"))).toBe(true);
});

test("wide-directory leaves exactly seven children clean", () => {
  const modules = Array.from({ length: 7 }, (_, i) =>
    lintModuleAt(i, `bucket/f${i}.ts`),
  );
  expect(lintCodes(makeLintTestModel({ modules }))).not.toContain(
    "wide-directory",
  );
});

test("wide-directory counts a one-character directory name", () => {
  const modules = Array.from({ length: 8 }, (_, i) =>
    lintModuleAt(i, `q/f${i}.ts`),
  );
  const d = runLints(makeLintTestModel({ modules }), DEFAULT_OPTIONS).find(
    (x) => x.code === "wide-directory",
  );
  expect(d?.file).toBe("q");
});

test("wide-directory leaves a narrow directory clean", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
  });
  expect(lintCodes(model)).not.toContain("wide-directory");
});
