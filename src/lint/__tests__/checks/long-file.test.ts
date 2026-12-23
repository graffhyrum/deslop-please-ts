import { test, expect } from "bun:test";
import { runLints } from "../../run.ts";
import { DEFAULT_OPTIONS } from "../../types.ts";
import {
  LINT_TEST_ROOT,
  lintCodes,
  lintModuleAt,
  makeLintTestModel,
} from "../lint-test-model.ts";

test("long-file flags a file over the line limit", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "dir/big.ts", 301)],
  });
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "long-file",
  );
  expect(d?.file).toBe("dir/big.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
});

test("long-file leaves a file at the line limit clean", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "big.ts", 300)],
  });
  expect(lintCodes(model)).not.toContain("long-file");
});

test("long-file flags a path whose only extra segment is a dot", () => {
  const model = makeLintTestModel({
    modules: [{ id: 0, path: `${LINT_TEST_ROOT}/./big.ts`, lines: 400 }],
  });
  expect(lintCodes(model)).toContain("long-file");
});

test("long-file skips a hidden directory", () => {
  const model = makeLintTestModel({
    modules: [{ id: 0, path: `${LINT_TEST_ROOT}/.hidden/big.ts`, lines: 400 }],
  });
  expect(lintCodes(model)).not.toContain("long-file");
});

test("long-file exempts test files", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "big.test.ts", 400)],
  });
  expect(lintCodes(model)).not.toContain("long-file");
});

test("long-file leaves short files clean", () => {
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "small.ts", 10)],
  });
  expect(lintCodes(model)).not.toContain("long-file");
});
