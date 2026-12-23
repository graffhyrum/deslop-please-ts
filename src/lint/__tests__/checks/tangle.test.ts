import { test, expect } from "bun:test";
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

test("tangle flags a group larger than held-in-mind across modules", () => {
  const items = Array.from({ length: 8 }, (_, i) => lintFunctionItem(i, i % 2));
  const references = items.map((it, i) =>
    lintRef(it.owner, it.id, items[(i + 1) % items.length]?.id ?? 0),
  );
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    items,
    references,
  });
  expect(lintCodes(model)).toContain("tangle");
  const d = runLints(model, DEFAULT_OPTIONS).find((x) => x.code === "tangle");
  expect(d?.column).toBe(1);
});

test("tangle keeps a reference whose holder lives in another module", () => {
  const items = Array.from({ length: 8 }, (_, i) => lintFunctionItem(i, i % 2));
  const references = items.map((it, i) => {
    const next = items[(i + 1) % items.length];
    if (!next) throw new Error("cycle item missing");
    return lintRef(next.owner, it.id, next.id);
  });
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    items,
    references,
  });
  expect(lintCodes(model)).toContain("tangle");
});

test("tangle leaves a group of exactly seven items clean", () => {
  const items = Array.from({ length: 7 }, (_, i) => lintFunctionItem(i, i % 2));
  const references = items.map((it, i) => {
    const next = items[(i + 1) % items.length];
    if (!next) throw new Error("cycle item missing");
    return lintRef(2, it.id, next.id);
  });
  const model = makeLintTestModel({
    modules: [lintModuleAt(0, "a.ts"), lintModuleAt(1, "b.ts")],
    items,
    references,
  });
  expect(lintCodes(model)).not.toContain("tangle");
});

test("tangle ignores an excluded file", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    ...lintFunctionItem(i, i % 2),
    file: `${LINT_TEST_ROOT}/node_modules/pkg/lib.ts`,
  }));
  const references = items.map((it, i) =>
    lintRef(it.owner, it.id, items[(i + 1) % items.length]?.id ?? 0),
  );
  const model = makeLintTestModel({ items, references });
  expect(lintCodes(model)).not.toContain("tangle");
});

test("tangle leaves a small group clean", () => {
  const items = Array.from({ length: 3 }, (_, i) => lintFunctionItem(i, i % 2));
  const references = items.map((it, i) => {
    const next = items[(i + 1) % items.length];
    if (!next) throw new Error("cycle item missing");
    return lintRef(2, it.id, next.id);
  });
  const model = makeLintTestModel({ items, references });
  expect(lintCodes(model)).not.toContain("tangle");
});
