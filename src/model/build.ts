import * as ts from "typescript";
import path from "node:path";
import { collectImports, collectItems, collectReferences } from "./collect.ts";
import { composeModel } from "./query.ts";
import type { ImportEdge, Item, Model, Reference } from "./types.ts";

export function buildModel(root: string): Model {
  const configPath = ts.findConfigFile(
    root,
    (fileName) => ts.sys.fileExists(fileName),
    "tsconfig.json",
  );
  if (!configPath) throw new Error(`no tsconfig.json found under ${root}`);
  const { config, error } = ts.readConfigFile(configPath, (fileName) =>
    ts.sys.readFile(fileName),
  );
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  }
  const parsed = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    path.dirname(configPath),
  );
  const program = ts.createProgram({
    rootNames: parsed.fileNames,
    options: parsed.options,
  });
  const checker = program.getTypeChecker();
  const sourceFiles = program
    .getSourceFiles()
    .filter(
      (sf) => !sf.isDeclarationFile && !sf.fileName.includes("node_modules"),
    );
  return assemble(root, sourceFiles, checker);
}

export function formatModel(model: Model): string {
  const lines: string[] = [];
  lines.push(`Model root: ${model.root}`);
  lines.push(`Modules (${model.modules.length}):`);
  for (const m of model.modules) lines.push(`  [${m.id}] ${m.path}`);
  lines.push(`Items (${model.items.length}):`);
  for (const it of model.items) {
    lines.push(
      `  [${it.id}] ${it.kind} ${it.name} (module ${it.owner}, parent ${it.parent ?? "none"}, ${it.file}:${it.line})`,
    );
  }
  lines.push(`References (${model.references.length}):`);
  for (const r of model.references) {
    lines.push(
      `  ${r.file}:${r.line} module ${r.from} holder ${r.holder ?? "none"} -> item ${r.item} copies=${r.copies}`,
    );
  }
  lines.push(`Imports (${model.imports.length}):`);
  for (const e of model.imports) {
    lines.push(
      `  module ${e.from} -> module ${e.to} typeOnly=${e.typeOnly} dynamic=${e.dynamic}`,
    );
  }
  return lines.join("\n");
}

function assemble(
  root: string,
  sourceFiles: readonly ts.SourceFile[],
  checker: ts.TypeChecker,
): Model {
  const modules = indexModules(sourceFiles);
  const pathToModule = new Map(modules.map((m) => [m.path, m.id]));
  const items: Item[] = [];
  const nodeToItem = new Map<ts.Node, number>();
  const symbolToItem = new Map<ts.Symbol, number>();
  for (const sf of sourceFiles) {
    const moduleId = pathToModule.get(sf.fileName);
    if (moduleId === undefined) continue;
    collectItems(sf, moduleId, checker, items, nodeToItem, symbolToItem);
  }
  const references: Reference[] = [];
  for (const sf of sourceFiles) {
    const moduleId = pathToModule.get(sf.fileName);
    if (moduleId === undefined) continue;
    collectReferences(
      sf,
      moduleId,
      checker,
      symbolToItem,
      nodeToItem,
      references,
    );
  }
  const imports: ImportEdge[] = [];
  for (const sf of sourceFiles) {
    const moduleId = pathToModule.get(sf.fileName);
    if (moduleId === undefined) continue;
    collectImports(sf, moduleId, checker, pathToModule, imports);
  }
  return composeModel({ root, modules, items, references, imports });
}

function indexModules(
  sourceFiles: readonly ts.SourceFile[],
): Model["modules"][number][] {
  return sourceFiles.map((sf, id) => ({
    id,
    path: sf.fileName,
    lines: sf.getLineStarts().length,
  }));
}
