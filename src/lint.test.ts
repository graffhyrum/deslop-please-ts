import { test, expect } from "bun:test";
import { firstNumber, firstString } from "./lint/checks.ts";
import { formatDiagnostics, runLints } from "./lint/run.ts";
import { CHECKS, DEFAULT_OPTIONS, type Check } from "./lint/types.ts";
import { composeModel } from "./model/query.ts";
import type {
  ImportEdge,
  Item,
  Model,
  ModuleInfo,
  Reference,
} from "./model/types.ts";

const ROOT = "/proj";

function makeModel(
  overrides: Partial<Parameters<typeof composeModel>[0]> = {},
): Model {
  return composeModel({
    root: ROOT,
    modules: [],
    items: [],
    references: [],
    imports: [],
    ...overrides,
  });
}

function moduleAt(id: number, name: string, lines = 1): ModuleInfo {
  return { id, path: `${ROOT}/${name}`, lines };
}

function functionItem(id: number, owner: number, exported = false): Item {
  return {
    id,
    kind: "function",
    name: `fn${id}`,
    owner,
    parent: null,
    file: `${ROOT}/lib.ts`,
    line: id + 1,
    exported,
  };
}

function ref(from: number, holder: number | null, item: number): Reference {
  return {
    file: `${ROOT}/app.ts`,
    line: 1,
    from,
    holder,
    item,
    copies: true,
  };
}

function edge(from: number, to: number, typeOnly = false): ImportEdge {
  return { from, to, typeOnly, dynamic: false };
}

function codes(model: Model): Check[] {
  return runLints(model, DEFAULT_OPTIONS).map((d) => d.code);
}

test("runLints reports nothing for an empty model", () => {
  expect(runLints(makeModel(), DEFAULT_OPTIONS)).toEqual([]);
});

test("module-cycle flags a two-file import cycle", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    imports: [edge(0, 1), edge(1, 0)],
  });
  expect(codes(model)).toContain("module-cycle");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "module-cycle",
  );
  expect(d?.file).toBe("a.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
  expect(d?.notes[0]).toBe("cycle: a.ts -> b.ts -> a.ts");
});

test("module-cycle names every module in a three-file cycle", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts"), moduleAt(2, "c.ts")],
    imports: [edge(0, 1), edge(1, 2), edge(2, 0)],
  });
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "module-cycle",
  );
  expect(d?.notes[0]).toBe("cycle: a.ts -> b.ts -> c.ts -> a.ts");
});

test("module-cycle records one cycle when the same edge is imported twice", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts")],
    imports: [edge(0, 0), edge(0, 0)],
  });
  const found = runLints(model, DEFAULT_OPTIONS).filter(
    (x) => x.code === "module-cycle",
  );
  expect(found.length).toBe(1);
  expect(found[0]?.file).toBe("a.ts");
});

test("module-cycle ignores type-only imports", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    imports: [edge(0, 1, true), edge(1, 0, true)],
  });
  expect(codes(model)).not.toContain("module-cycle");
});

test("module-cycle flags a self import", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts")],
    imports: [edge(0, 0)],
  });
  expect(codes(model)).toContain("module-cycle");
});

test("module-cycle leaves an acyclic graph clean", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    imports: [edge(0, 1)],
  });
  expect(codes(model)).not.toContain("module-cycle");
});

test("tangle flags a group larger than held-in-mind across modules", () => {
  const items = Array.from({ length: 8 }, (_, i) => functionItem(i, i % 2));
  const references = items.map((it, i) =>
    ref(it.owner, it.id, items[(i + 1) % items.length]?.id ?? 0),
  );
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    items,
    references,
  });
  expect(codes(model)).toContain("tangle");
  const d = runLints(model, DEFAULT_OPTIONS).find((x) => x.code === "tangle");
  expect(d?.column).toBe(1);
});

test("tangle keeps a reference whose holder lives in another module", () => {
  const items = Array.from({ length: 8 }, (_, i) => functionItem(i, i % 2));
  const references = items.map((it, i) => {
    const next = items[(i + 1) % items.length];
    if (!next) throw new Error("cycle item missing");
    return ref(next.owner, it.id, next.id);
  });
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    items,
    references,
  });
  expect(codes(model)).toContain("tangle");
});

test("tangle leaves a group of exactly seven items clean", () => {
  const items = Array.from({ length: 7 }, (_, i) => functionItem(i, i % 2));
  const references = items.map((it, i) => {
    const next = items[(i + 1) % items.length];
    if (!next) throw new Error("cycle item missing");
    return ref(2, it.id, next.id);
  });
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
    items,
    references,
  });
  expect(codes(model)).not.toContain("tangle");
});

test("tangle ignores an excluded file", () => {
  const items = Array.from({ length: 8 }, (_, i) => ({
    ...functionItem(i, i % 2),
    file: `${ROOT}/node_modules/pkg/lib.ts`,
  }));
  const references = items.map((it, i) =>
    ref(it.owner, it.id, items[(i + 1) % items.length]?.id ?? 0),
  );
  const model = makeModel({ items, references });
  expect(codes(model)).not.toContain("tangle");
});

test("tangle leaves a small group clean", () => {
  const items = Array.from({ length: 3 }, (_, i) => functionItem(i, i % 2));
  const references = items.map((it, i) =>
    ref(it.owner, it.id, items[(i + 1) % items.length]?.id ?? 0),
  );
  const model = makeModel({ items, references });
  expect(codes(model)).not.toContain("tangle");
});

test("field-leak flags a field referenced from another module", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${ROOT}/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeModel({
    modules: [moduleAt(0, "box.ts"), moduleAt(1, "app.ts")],
    items: [field],
    references: [ref(1, null, 0)],
  });
  expect(codes(model)).toContain("field-leak");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "field-leak",
  );
  expect(d?.message).toContain("value");
  expect(d?.column).toBe(1);
  expect(d?.notes.some((n) => n.includes("app.ts:1"))).toBe(true);
});

test("field-leak ignores a function referenced from another module", () => {
  const model = makeModel({
    modules: [moduleAt(0, "lib.ts"), moduleAt(1, "app.ts")],
    items: [functionItem(0, 0, true)],
    references: [ref(1, null, 0)],
  });
  expect(codes(model)).not.toContain("field-leak");
});

test("field-leak ignores an excluded file", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${ROOT}/node_modules/pkg/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeModel({
    items: [field],
    references: [ref(1, null, 0)],
  });
  expect(codes(model)).not.toContain("field-leak");
});

test("field-leak ignores a field used only inside its own module", () => {
  const field: Item = {
    id: 0,
    kind: "field",
    name: "value",
    owner: 0,
    parent: null,
    file: `${ROOT}/box.ts`,
    line: 2,
    exported: false,
  };
  const model = makeModel({
    modules: [moduleAt(0, "box.ts")],
    items: [field],
    references: [ref(0, null, 0)],
  });
  expect(codes(model)).not.toContain("field-leak");
});

test("shallow-module flags a caller learning more than seven exports", () => {
  const items = Array.from({ length: 8 }, (_, i) => functionItem(i, 0, true));
  const references = items.map((it) => ref(1, null, it.id));
  const model = makeModel({
    modules: [moduleAt(0, "lib.ts"), moduleAt(1, "app.ts")],
    items,
    references,
  });
  expect(codes(model)).toContain("shallow-module");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "shallow-module",
  );
  expect(d?.file).toBe("lib.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
  expect(d?.notes[0]).toBe("caller: app.ts");
});

test("shallow-module leaves exactly seven exports clean", () => {
  const items = Array.from({ length: 7 }, (_, i) => functionItem(i, 0, true));
  const references = items.map((it) => ref(1, null, it.id));
  const model = makeModel({
    modules: [moduleAt(0, "lib.ts"), moduleAt(1, "app.ts")],
    items,
    references,
  });
  expect(codes(model)).not.toContain("shallow-module");
});

test("shallow-module ignores exports that are not exported", () => {
  const items = Array.from({ length: 8 }, (_, i) => functionItem(i, 0, false));
  const references = items.map((it) => ref(1, null, it.id));
  const model = makeModel({ items, references });
  expect(codes(model)).not.toContain("shallow-module");
});

test("shallow-module leaves a narrow interface clean", () => {
  const items = Array.from({ length: 3 }, (_, i) => functionItem(i, 0, true));
  const references = items.map((it) => ref(1, null, it.id));
  const model = makeModel({ items, references });
  expect(codes(model)).not.toContain("shallow-module");
});

test("wide-directory flags a directory with eight direct children", () => {
  const modules = Array.from({ length: 8 }, (_, i) =>
    moduleAt(i, `bucket/f${i}.ts`),
  );
  const model = makeModel({ modules });
  expect(codes(model)).toContain("wide-directory");
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "wide-directory",
  );
  expect(d?.file).toBe("bucket");
  expect(d?.column).toBe(1);
  expect(d?.notes.some((n) => n.includes("children:"))).toBe(true);
});

test("wide-directory leaves exactly seven children clean", () => {
  const modules = Array.from({ length: 7 }, (_, i) =>
    moduleAt(i, `bucket/f${i}.ts`),
  );
  expect(codes(makeModel({ modules }))).not.toContain("wide-directory");
});

test("wide-directory counts a one-character directory name", () => {
  const modules = Array.from({ length: 8 }, (_, i) =>
    moduleAt(i, `q/f${i}.ts`),
  );
  const d = runLints(makeModel({ modules }), DEFAULT_OPTIONS).find(
    (x) => x.code === "wide-directory",
  );
  expect(d?.file).toBe("q");
});

test("wide-directory leaves a narrow directory clean", () => {
  const model = makeModel({
    modules: [moduleAt(0, "a.ts"), moduleAt(1, "b.ts")],
  });
  expect(codes(model)).not.toContain("wide-directory");
});

test("long-file flags a file over the line limit", () => {
  const model = makeModel({ modules: [moduleAt(0, "dir/big.ts", 301)] });
  const d = runLints(model, DEFAULT_OPTIONS).find(
    (x) => x.code === "long-file",
  );
  expect(d?.file).toBe("dir/big.ts");
  expect(d?.line).toBe(1);
  expect(d?.column).toBe(1);
});

test("long-file leaves a file at the line limit clean", () => {
  const model = makeModel({ modules: [moduleAt(0, "big.ts", 300)] });
  expect(codes(model)).not.toContain("long-file");
});

test("long-file flags a path whose only extra segment is a dot", () => {
  const model = makeModel({
    modules: [{ id: 0, path: `${ROOT}/./big.ts`, lines: 400 }],
  });
  expect(codes(model)).toContain("long-file");
});

test("long-file skips a hidden directory", () => {
  const model = makeModel({
    modules: [{ id: 0, path: `${ROOT}/.hidden/big.ts`, lines: 400 }],
  });
  expect(codes(model)).not.toContain("long-file");
});

test("long-file exempts test files", () => {
  const model = makeModel({ modules: [moduleAt(0, "big.test.ts", 400)] });
  expect(codes(model)).not.toContain("long-file");
});

test("long-file leaves short files clean", () => {
  const model = makeModel({ modules: [moduleAt(0, "small.ts", 10)] });
  expect(codes(model)).not.toContain("long-file");
});

test("excluded vendor paths are not linted", () => {
  const model = makeModel({
    modules: [{ id: 0, path: `${ROOT}/node_modules/pkg/big.ts`, lines: 500 }],
  });
  expect(runLints(model, DEFAULT_OPTIONS)).toEqual([]);
});

test("options override the held-in-mind and line thresholds", () => {
  const model = makeModel({
    modules: [moduleAt(0, "big.ts", 12)],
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
    file: `${ROOT}/box.ts`,
    line,
    exported: false,
  });
  const model = makeModel({
    modules: [moduleAt(0, "box.ts"), moduleAt(1, "app.ts")],
    items: [field(0, "declaredLater", 9), field(1, "declaredFirst", 3)],
    references: [ref(1, null, 0), ref(1, null, 1)],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.length).toBe(2);
  expect(found.map((d) => d.line)).toEqual([3, 9]);
});

test("diagnostics on the same file and line are sorted by code", () => {
  const children = Array.from({ length: 8 }, (_, i) =>
    moduleAt(i + 1, `bucket/f${i}.ts`),
  );
  const model = makeModel({
    modules: [{ id: 0, path: `${ROOT}/bucket`, lines: 301 }, ...children],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.map((d) => d.code)).toEqual(["long-file", "wide-directory"]);
});

test("diagnostics are sorted by file then code", () => {
  const model = makeModel({
    modules: [moduleAt(1, "z.ts", 301), moduleAt(0, "big.ts", 301)],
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
    file: `${ROOT}/box.ts`,
    line,
    exported: false,
  });
  const model = makeModel({
    modules: [moduleAt(0, "box.ts"), moduleAt(1, "app.ts")],
    items: [field(0, 4), field(1, 3)],
    references: [ref(1, null, 0), ref(1, null, 1)],
  });
  const found = runLints(model, DEFAULT_OPTIONS);
  expect(found.map((d) => d.line)).toEqual([3, 4]);
});

test("formatDiagnostics renders rustc-style output", () => {
  const model = makeModel({ modules: [moduleAt(0, "big.ts", 301)] });
  const text = formatDiagnostics(runLints(model, DEFAULT_OPTIONS));
  expect(text).toContain("error[long-file]:");
  expect(text).toContain("--> big.ts:1:1");
  expect(text).toContain("= note:");
});

test("first helpers reject an empty list", () => {
  expect(() => firstNumber([])).toThrow("missing number");
  expect(() => firstString([])).toThrow("missing string");
});

test("CHECKS lists all six lints", () => {
  expect(CHECKS).toEqual([
    "module-cycle",
    "tangle",
    "field-leak",
    "shallow-module",
    "wide-directory",
    "long-file",
  ]);
});
