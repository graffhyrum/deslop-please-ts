import { test, expect } from "bun:test";
import { composeModel, itemAt, moduleAt } from "./query.ts";
import type { Item, ModuleInfo } from "./types.ts";

const ROOT = "/proj";

function moduleAtInfo(id: number, rel: string): ModuleInfo {
  return { id, path: `${ROOT}/${rel}`, lines: 10 };
}

function sampleItem(id: number, owner: number): Item {
  return {
    id,
    kind: "function",
    name: `fn${id}`,
    owner,
    parent: null,
    file: `${ROOT}/lib.ts`,
    line: id + 1,
    exported: false,
  };
}

test("composeModel builds indexes aligned with module and item ids", () => {
  const modules = [moduleAtInfo(0, "a.ts"), moduleAtInfo(1, "b.ts")];
  const items = [sampleItem(0, 0), sampleItem(1, 1)];
  const model = composeModel({
    root: ROOT,
    modules,
    items,
    references: [],
    imports: [],
  });
  expect(model.moduleById.get(0)?.path).toEndWith("a.ts");
  expect(model.moduleById.get(1)?.path).toEndWith("b.ts");
  expect(model.itemById.get(0)?.name).toBe("fn0");
  expect(model.itemById.get(1)?.name).toBe("fn1");
  expect(model.moduleById.size).toBe(2);
  expect(model.itemById.size).toBe(2);
});

test("itemAt and moduleAt read through the indexes", () => {
  const modules = [moduleAtInfo(0, "main.ts")];
  const items = [sampleItem(0, 0)];
  const model = composeModel({
    root: ROOT,
    modules,
    items,
    references: [],
    imports: [],
  });
  expect(moduleAt(model, 0)?.id).toBe(0);
  expect(moduleAt(model, 99)).toBeUndefined();
  expect(itemAt(model, 0)?.id).toBe(0);
  expect(itemAt(model, 99)).toBeUndefined();
});

test("composeModel leaves sparse ids out of the maps", () => {
  const modules = [moduleAtInfo(5, "only.ts")];
  const items = [sampleItem(3, 5)];
  const model = composeModel({
    root: ROOT,
    modules,
    items,
    references: [],
    imports: [],
  });
  expect(model.moduleById.has(0)).toBe(false);
  expect(model.moduleById.get(5)?.path).toEndWith("only.ts");
  expect(model.itemById.get(3)?.owner).toBe(5);
});
