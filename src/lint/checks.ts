import path from "node:path";
import type { Item, Model, ModuleId, Reference } from "../model/types.ts";
import { isTestFile } from "../../test-file.ts";
import { stronglyConnectedComponents } from "./graph.ts";
import type { Diagnostic, LintOptions } from "./types.ts";

export function moduleCycle(model: Model, options: LintOptions): Diagnostic[] {
  const adjacency = new Map<number, Set<number>>();
  for (const m of model.modules) adjacency.set(m.id, new Set());
  const selfLoops = new Set<number>();
  for (const edge of model.imports) {
    if (edge.typeOnly) continue;
    if (edge.from === edge.to) selfLoops.add(edge.from);
    const neighbours = adjacency.get(edge.from);
    if (neighbours !== undefined) neighbours.add(edge.to);
  }

  const components = stronglyConnectedComponents(
    model.modules.map((m) => m.id),
    asLists(adjacency),
  );
  const out: Diagnostic[] = [];
  for (const component of components) {
    const head = firstNumber(component);
    const cyclic =
      component.length > 1 || (component.length === 1 && selfLoops.has(head));
    if (!cyclic) continue;
    const names = component.map((id) => relative(model, modulePath(model, id)));
    names.sort();
    const file = firstString(names);
    if (isExcluded(modulePath(model, head), options)) continue;
    out.push({
      code: "module-cycle",
      message: `${names.length} modules form an import cycle`,
      file,
      line: 1,
      column: 1,
      notes: [`cycle: ${names.join(" -> ")} -> ${file}`],
    });
  }
  return out;
}

export function tangle(model: Model, options: LintOptions): Diagnostic[] {
  const adjacency = new Map<number, Set<number>>();
  for (const item of model.items) adjacency.set(item.id, new Set());
  for (const ref of model.references) {
    if (ref.holder === null) continue;
    const target = itemById(model, ref.item);
    if (!target) continue;
    const holder = itemById(model, ref.holder);
    if (!holder) continue;
    if (target.owner === ref.from && holder.owner === ref.from) continue;
    const neighbours = adjacency.get(ref.holder);
    if (neighbours !== undefined) neighbours.add(ref.item);
  }

  const components = stronglyConnectedComponents(
    model.items.map((i) => i.id),
    asLists(adjacency),
  );
  const out: Diagnostic[] = [];
  for (const component of components) {
    if (component.length <= options.heldInMind) continue;
    const owners = new Set<number>();
    for (const id of component) {
      const item = itemById(model, id);
      if (item) owners.add(item.owner);
    }
    if (owners.size < 2) continue;
    const head = firstNumber(component);
    const first = itemById(model, head);
    if (first === undefined || isExcluded(first.file, options)) continue;
    out.push({
      code: "tangle",
      message: `${component.length} items mutually reference each other across ${owners.size} modules`,
      file: relative(model, first.file),
      line: first.line,
      column: 1,
      notes: [`held-in-mind limit is ${options.heldInMind}`],
    });
  }
  return out;
}

export function fieldLeak(model: Model, options: LintOptions): Diagnostic[] {
  const byField = new Map<number, Reference[]>();
  for (const ref of model.references) {
    const item = itemById(model, ref.item);
    if (item === undefined || item.kind !== "field") continue;
    if (item.owner === ref.from) continue;
    const existing = byField.get(item.id) ?? [];
    existing.push(ref);
    byField.set(item.id, existing);
  }

  const out: Diagnostic[] = [];
  for (const [id, refs] of byField) {
    const item = itemById(model, id);
    if (item === undefined || isExcluded(item.file, options)) continue;
    const places = refs
      .map((r) => `${relative(model, r.file)}:${r.line}`)
      .sort();
    const owner = modulePath(model, item.owner);
    out.push({
      code: "field-leak",
      message: `\`${item.name}\` is known outside its module in ${places.length} place(s)`,
      file: relative(model, item.file),
      line: item.line,
      column: 1,
      notes: [
        `owner: ${relative(model, owner)}`,
        ...places.map((p) => `used at ${p}`),
      ],
    });
  }
  return out;
}

export function shallowModule(
  model: Model,
  options: LintOptions,
): Diagnostic[] {
  const learned = new Map<string, Set<number>>();
  for (const ref of model.references) {
    const item = itemById(model, ref.item);
    if (item === undefined || item.exported === false) continue;
    if (item.owner === ref.from) continue;
    const key = `${ref.from}:${item.owner}`;
    const set = learned.get(key) ?? new Set<number>();
    set.add(item.id);
    learned.set(key, set);
  }

  const out: Diagnostic[] = [];
  for (const [key, set] of learned) {
    if (set.size <= options.heldInMind) continue;
    const colon = key.indexOf(":");
    const caller = modulePath(model, Number(key.slice(0, colon)));
    const owner = modulePath(model, Number(key.slice(colon + 1)));
    if (isExcluded(owner, options)) continue;
    out.push({
      code: "shallow-module",
      message: `a caller learns ${set.size} exports of a module, more than the held-in-mind limit`,
      file: relative(model, owner),
      line: 1,
      column: 1,
      notes: [
        `caller: ${relative(model, caller)}`,
        `interface should be narrowed to at most ${options.heldInMind} exports`,
      ],
    });
  }
  return out;
}

export function wideDirectory(
  model: Model,
  options: LintOptions,
): Diagnostic[] {
  const children = new Map<string, Set<string>>();
  for (const m of model.modules) {
    if (isExcluded(m.path, options)) continue;
    const rel = path.relative(model.root, m.path);
    const segments = rel.split(/[\\/]/).filter((s) => s !== "");
    let dir = model.root;
    for (const segment of segments) {
      const kids = children.get(dir) ?? new Set<string>();
      kids.add(segment);
      children.set(dir, kids);
      dir = path.join(dir, segment);
    }
  }

  const out: Diagnostic[] = [];
  for (const [dir, kids] of children) {
    if (kids.size <= options.heldInMind) continue;
    if (isExcluded(dir, options)) continue;
    if (dir === model.root) continue;
    const names = [...kids].sort();
    out.push({
      code: "wide-directory",
      message: `directory has ${kids.size} direct children, more than the held-in-mind limit`,
      file: relative(model, dir),
      line: 1,
      column: 1,
      notes: [
        `children: ${names.join(", ")}`,
        `limit is ${options.heldInMind}`,
      ],
    });
  }
  return out;
}

export function longFile(model: Model, options: LintOptions): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const m of model.modules) {
    if (m.lines <= options.maxLines) continue;
    if (isExcluded(m.path, options)) continue;
    if (isTestFile(m.path) || m.path.endsWith(".d.ts")) continue;
    out.push({
      code: "long-file",
      message: `file has ${m.lines} lines, more than the ${options.maxLines} line limit`,
      file: relative(model, m.path),
      line: 1,
      column: 1,
      notes: [
        "split this file into deeper modules behind a narrower interface",
      ],
    });
  }
  return out;
}

export function firstNumber(values: readonly number[]): number {
  for (const value of values) return value;
  throw new Error("missing number");
}

export function firstString(values: readonly string[]): string {
  for (const value of values) return value;
  throw new Error("missing string");
}

function itemById(model: Model, id: number): Item | undefined {
  return model.items.find((i) => i.id === id);
}

function asLists(
  adjacency: ReadonlyMap<number, ReadonlySet<number>>,
): Map<number, number[]> {
  return new Map([...adjacency].map(([id, next]) => [id, [...next]]));
}

function modulePath(model: Model, id: ModuleId): string {
  return model.modules.find((m) => m.id === id)?.path ?? model.root;
}

function relative(model: Model, file: string): string {
  const rel = path.relative(model.root, file);
  return rel === "" ? path.basename(file) : rel;
}

function isExcluded(file: string, options: LintOptions): boolean {
  return file
    .split(/[\\/]/)
    .some((segment) => excludedSegment(segment, options));
}

function excludedSegment(segment: string, options: LintOptions): boolean {
  if (options.excluded.includes(segment)) return true;
  return segment.startsWith(".") && segment.length > 1;
}
