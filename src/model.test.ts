import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildModel, formatModel } from "./model/build.ts";
import { ITEM_KINDS } from "./model/types.ts";

const SAMPLE = path.resolve("tests/fixtures/sample");
const ASSIGN = path.resolve("tests/fixtures/assign");
const REEXPORT = path.resolve("tests/fixtures/reexport");
const DYNAMIC = path.resolve("tests/fixtures/dynamic");
const NAMES = path.resolve("tests/fixtures/names");
const COPIES = path.resolve("tests/fixtures/copies");

const models = new Map<string, ReturnType<typeof buildModel>>();
function modelFor(dir: string): ReturnType<typeof buildModel> {
  let model = models.get(dir);
  if (model === undefined) {
    model = buildModel(dir);
    models.set(dir, model);
  }
  return model;
}

function refIn(
  model: ReturnType<typeof buildModel>,
  holderName: string,
  itemName: string,
) {
  const holder = model.items.find((i) => i.name === holderName);
  const item = model.items.find((i) => i.name === itemName);
  return model.references.find(
    (r) => r.holder === holder?.id && r.item === item?.id,
  );
}

test("item kinds name the declarations the model records", () => {
  expect(ITEM_KINDS).toContain("field");
  expect(ITEM_KINDS).toContain("type");
  expect(ITEM_KINDS).not.toContain("method");
});

test("buildModel discovers the fixture modules", () => {
  const model = modelFor(SAMPLE);
  const paths = model.modules.map((m) => path.basename(m.path)).sort();
  expect(paths).toEqual(["helper.ts", "main.ts"]);
});

test("buildModel indexes every module and item by id", () => {
  const model = modelFor(SAMPLE);
  for (const module of model.modules) {
    expect(model.moduleById.get(module.id)).toEqual(module);
  }
  for (const item of model.items) {
    expect(model.itemById.get(item.id)).toEqual(item);
  }
});

test("buildModel extracts items including classes, functions, fields, constants", () => {
  const model = modelFor(SAMPLE);
  const names = model.items.map((i) => i.name);
  expect(names).toContain("Store");
  expect(names).toContain("double");
  expect(names).toContain("LIMIT");
  expect(names).toContain("items");
  expect(names).toContain("count");
  expect(names).toContain("add");
  expect(
    model.items.every((item) =>
      model.modules.some((module) => module.id === item.owner),
    ),
  ).toBe(true);
  const store = model.items.find((i) => i.name === "Store");
  const itemsField = model.items.find((i) => i.name === "items");
  expect(store?.line).toBe(1);
  expect(itemsField?.parent).toBe(store?.id);
  expect(itemsField?.line).toBe(2);
});

test("buildModel records cross-file references", () => {
  const model = modelFor(SAMPLE);
  const mainModule = model.modules.find((m) => m.path.endsWith("main.ts"));
  expect(mainModule).toBeDefined();
  const mainRefs = model.references.filter((r) => r.from === mainModule?.id);
  expect(mainRefs.length).toBeGreaterThan(0);
});

test("buildModel resolves a reference to its owning item", () => {
  const model = modelFor(SAMPLE);
  const doubleItem = model.items.find((i) => i.name === "double");
  expect(doubleItem).toBeDefined();
  const ref = model.references.find((r) => r.item === doubleItem?.id);
  expect(ref).toBeDefined();
});

test("buildModel marks exported declarations", () => {
  const model = modelFor(SAMPLE);
  const doubleItem = model.items.find((i) => i.name === "double");
  const secretItem = model.items.find((i) => i.name === "secret");
  const limitItem = model.items.find((i) => i.name === "LIMIT");
  expect(limitItem?.exported).toBe(true);
  expect(doubleItem?.exported).toBe(true);
  expect(secretItem?.exported).toBe(false);
});

test("buildModel records import edges between modules", () => {
  const model = modelFor(SAMPLE);
  const edge = model.imports.find((e) => !e.typeOnly);
  expect(edge).toBeDefined();
  const from = model.modules.find((m) => m.id === edge?.from);
  const to = model.modules.find((m) => m.id === edge?.to);
  expect(path.basename(from?.path ?? "")).toBe("main.ts");
  expect(path.basename(to?.path ?? "")).toBe("helper.ts");
});

test("buildModel records a physical line count per module", () => {
  const model = modelFor(SAMPLE);
  expect(model.modules.every((m) => m.lines > 0)).toBe(true);
});

test("computeCopies marks chained field access as non-copy", () => {
  const model = modelFor(SAMPLE);
  const itemsItem = model.items.find((i) => i.name === "items");
  expect(itemsItem).toBeDefined();
  const ref = model.references.find((r) => r.item === itemsItem?.id);
  expect(ref?.copies).toBe(false);
});

test("computeCopies marks a simple read as a copy", () => {
  const model = modelFor(SAMPLE);
  const countItem = model.items.find((i) => i.name === "count");
  expect(countItem).toBeDefined();
  const ref = model.references.find((r) => r.item === countItem?.id);
  expect(ref?.copies).toBe(true);
});

test("computeCopies marks an assignment LHS as non-copy", () => {
  const model = modelFor(ASSIGN);
  const mutItem = model.items.find((i) => i.name === "MUT");
  expect(mutItem).toBeDefined();
  const ref = model.references.find(
    (r) => r.item === mutItem?.id && r.copies === false,
  );
  expect(ref).toBeDefined();
});

test("formatModel produces a readable summary", () => {
  const model = modelFor(SAMPLE);
  const text = formatModel(model);
  expect(text).toContain("Modules (2)");
  expect(text).toContain("Store");
  expect(text).toContain("References");
  expect(text).toContain("Imports");
});

test("buildModel reports a missing tsconfig clearly", () => {
  expect(() => buildModel("/tmp/opencode/deslop-no-config-here")).toThrow(
    /no tsconfig.json found/,
  );
});

test("buildModel reports a tsconfig it cannot parse", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "deslop-bad-config-"));
  try {
    await Bun.write(
      path.join(dir, "tsconfig.json"),
      '{\n  "compilerOptions": { "target": "ES2022" },\n  "include": ["*.ts"\n}\n',
    );
    expect(() => buildModel(dir)).toThrow(/expected/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("buildModel records a re-export as an import edge", () => {
  const model = modelFor(REEXPORT);
  const agg = model.modules.find((m) => m.path.endsWith("agg.ts"));
  const base = model.modules.find((m) => m.path.endsWith("base.ts"));
  const edges = model.imports.filter(
    (e) => e.from === agg?.id && e.to === base?.id,
  );
  expect(edges.length).toBe(2);
  expect(edges.some((e) => e.typeOnly)).toBe(true);
  expect(edges.some((e) => !e.typeOnly && !e.dynamic)).toBe(true);
});

test("buildModel records a dynamic import as a dynamic edge", () => {
  const model = modelFor(DYNAMIC);
  const edge = model.imports.find((e) => e.dynamic);
  expect(edge).toBeDefined();
  expect(edge?.dynamic).toBe(true);
  expect(edge?.typeOnly).toBe(false);
  const from = model.modules.find((m) => m.id === edge?.from);
  const to = model.modules.find((m) => m.id === edge?.to);
  expect(path.basename(from?.path ?? "")).toBe("main.ts");
  expect(path.basename(to?.path ?? "")).toBe("late.ts");
});

test("buildModel names a field declared with a string literal", () => {
  const model = modelFor(NAMES);
  const name = model.items.find((i) => i.name === "stringField");
  expect(name?.kind).toBe("field");
});

test("buildModel does not treat an interface member or a type-alias member as a field", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "deslop-iface-"));
  try {
    await Bun.write(
      path.join(dir, "tsconfig.json"),
      '{ "compilerOptions": { "strict": true }, "include": ["box.ts"] }\n',
    );
    await Bun.write(
      path.join(dir, "box.ts"),
      "export interface Box { value: number }\nexport type Bag = { count: number }\n",
    );
    const model = buildModel(dir);
    const fields = model.items.filter((item) => item.kind === "field");
    expect(fields).toEqual([]);
    expect(model.items.some((item) => item.name === "Box")).toBe(true);
    expect(model.items.some((item) => item.name === "Bag")).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("buildModel keeps a quoted field name and skips a computed one", () => {
  const model = modelFor(NAMES);
  const fields = model.items
    .filter((i) => i.kind === "field")
    .map((i) => i.name);
  expect(fields).toContain("stringField");
  expect(fields).toContain("quotedField");
  expect(fields).not.toContain("computedName");
});

test("computeCopies marks an element-access key read as a copy", () => {
  const model = modelFor(COPIES);
  expect(refIn(model, "readByKey", "KEY")?.copies).toBe(true);
  expect(refIn(model, "readByKey", "table")?.copies).toBe(false);
});

test("computeCopies marks the object of a field read as a non-copy", () => {
  const model = buildModel(COPIES);
  expect(refIn(model, "addAmount", "box")?.copies).toBe(false);
});

test("computeCopies marks an element-access key write as non-copy", () => {
  const model = modelFor(COPIES);
  expect(refIn(model, "writeByKey", "KEY")?.copies).toBe(false);
});

test("computeCopies marks a field read inside an element access as a copy", () => {
  const model = modelFor(COPIES);
  expect(refIn(model, "readNested", "amount")?.copies).toBe(true);
});

test("computeCopies marks a field read in an arithmetic expression as a copy", () => {
  const model = modelFor(COPIES);
  expect(refIn(model, "addAmount", "amount")?.copies).toBe(true);
});

test("buildModel omits declaration files", async () => {
  const model = await buildInTemp({
    "value.ts": "export const value = 1;\n",
    "extra.d.ts": "export declare const extra: number;\n",
  });
  const paths = model.modules.map((m) => path.basename(m.path));
  expect(paths).toContain("value.ts");
  expect(paths).not.toContain("extra.d.ts");
});

test("buildModel does not record an anonymous function as an item", async () => {
  const model = await buildInTemp({
    "anon.ts": "export default function () {\n  return 1;\n}\n",
  });
  expect(model.items.every((item) => item.name.length > 0)).toBe(true);
});

test("buildModel records a type-only import and a bare import", async () => {
  const model = await buildInTemp({
    "kinds.ts": "export type Id = string;\nexport const value = 1;\n",
    "use.ts":
      'import type { Id } from "./kinds.ts";\nimport "./kinds.ts";\nexport const id: Id = "a";\n',
  });
  const use = model.modules.find((module) => module.path.endsWith("use.ts"));
  const edges = model.imports.filter((edge) => edge.from === use?.id);
  const typeEdge = edges.find((edge) => edge.typeOnly);
  const bareEdge = edges.find((edge) => edge.typeOnly === false);
  expect(typeEdge?.typeOnly).toBe(true);
  expect(typeEdge?.dynamic).toBe(false);
  expect(bareEdge?.typeOnly).toBe(false);
  expect(bareEdge?.dynamic).toBe(false);
});

test("buildModel records an initializer identifier that is not the declaration name", async () => {
  const model = await buildInTemp({
    "alias.ts": "export const other = 1;\nexport const alias = other;\n",
  });
  expect(refIn(model, "alias", "other")).toBeDefined();
});

test("buildModel does not record a declaration name as a reference to itself", async () => {
  const model = await buildInTemp({
    "kinds.ts": [
      "export class C {",
      "  m(): void {}",
      "  get g(): number { return 1 }",
      "  set s(v: number) {}",
      "  p: number = 1",
      "}",
      "export interface I {",
      "  im(): void",
      "  ip: number",
      "}",
      "export type T = { tp: number }",
      "export enum E { A }",
      "export function f(): void {}",
      "export const v = 1",
      "",
    ].join("\n"),
  });
  for (const name of ["C", "m", "g", "s", "p", "I", "im", "T", "E", "f", "v"]) {
    const item = model.items.find((candidate) => candidate.name === name);
    expect(item).toBeDefined();
    const self = model.references.find(
      (reference) =>
        reference.item === item?.id && reference.line === item?.line,
    );
    expect(self).toBeUndefined();
  }
});

async function buildInTemp(files: Readonly<Record<string, string>>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "deslop-model-"));
  await Bun.write(
    path.join(dir, "tsconfig.json"),
    '{ "compilerOptions": { "strict": true }, "include": ["*.ts", "*.d.ts"] }\n',
  );
  for (const [name, text] of Object.entries(files)) {
    await Bun.write(path.join(dir, name), text);
  }
  try {
    return buildModel(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
