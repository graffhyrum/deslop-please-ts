import * as ts from "typescript";
import { computeCopies } from "./copies.ts";
import type {
  ImportEdge,
  Item,
  ItemId,
  ItemKind,
  ModuleId,
  Reference,
} from "./types.ts";

export function collectItems(
  sourceFile: ts.SourceFile,
  moduleId: ModuleId,
  checker: ts.TypeChecker,
  items: Item[],
  nodeToItem: Map<ts.Node, ItemId>,
  symbolToItem: Map<ts.Symbol, ItemId>,
): void {
  function visit(node: ts.Node, parentItemId: ItemId | null): void {
    if (ts.isVariableStatement(node)) {
      const exported = isExported(node);
      for (const decl of node.declarationList.declarations) {
        const n = ts.isIdentifier(decl.name) ? decl.name.text : null;
        if (n) {
          addItem(
            items,
            nodeToItem,
            symbolToItem,
            checker,
            "constant",
            n,
            decl,
            sourceFile,
            moduleId,
            parentItemId,
            exported,
          );
        }
      }
      ts.forEachChild(node, (c) => visit(c, parentItemId));
      return;
    }
    const kind = classifyDeclaration(node);
    const name = kind ? nameOf(node) : null;
    if (kind && name) {
      const id = addItem(
        items,
        nodeToItem,
        symbolToItem,
        checker,
        kind,
        name,
        node,
        sourceFile,
        moduleId,
        parentItemId,
        isExported(node),
      );
      const childParent = kind === "type" ? id : parentItemId;
      ts.forEachChild(node, (c) => visit(c, childParent));
      return;
    }
    ts.forEachChild(node, (c) => visit(c, parentItemId));
  }
  visit(sourceFile, null);
}

export function collectReferences(
  sourceFile: ts.SourceFile,
  moduleId: ModuleId,
  checker: ts.TypeChecker,
  symbolToItem: Map<ts.Symbol, ItemId>,
  nodeToItem: Map<ts.Node, ItemId>,
  refs: Reference[],
): void {
  function visit(node: ts.Node, holder: ItemId | null): void {
    const itemForNode = nodeToItem.get(node);
    const newHolder = itemForNode !== undefined ? itemForNode : holder;
    if (ts.isIdentifier(node)) {
      recordIdentifier(
        sourceFile,
        moduleId,
        checker,
        symbolToItem,
        node,
        holder,
        refs,
      );
    }
    ts.forEachChild(node, (c) => visit(c, newHolder));
  }
  visit(sourceFile, null);
}

export function collectImports(
  sourceFile: ts.SourceFile,
  moduleId: ModuleId,
  checker: ts.TypeChecker,
  pathToModule: Map<string, ModuleId>,
  edges: ImportEdge[],
): void {
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const typeOnly = clause?.isTypeOnly ?? false;
      addEdge(node.moduleSpecifier, typeOnly, false);
    } else if (ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier)
        addEdge(node.moduleSpecifier, node.isTypeOnly, false);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const arg = node.arguments[0];
      if (arg !== undefined) {
        if (ts.isStringLiteralLike(arg)) addEdge(arg, false, true);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  function addEdge(
    specifier: ts.Expression,
    typeOnly: boolean,
    dynamic: boolean,
  ): void {
    const sym = checker.getSymbolAtLocation(specifier);
    if (!sym) return;
    const decl = sym.declarations?.[0];
    if (decl === undefined) return;
    if (!ts.isSourceFile(decl)) return;
    const to = pathToModule.get(decl.fileName);
    if (to === undefined) return;
    edges.push({ from: moduleId, to, typeOnly, dynamic });
  }
}

function recordIdentifier(
  sourceFile: ts.SourceFile,
  moduleId: ModuleId,
  checker: ts.TypeChecker,
  symbolToItem: Map<ts.Symbol, ItemId>,
  node: ts.Identifier,
  holder: ItemId | null,
  refs: Reference[],
): void {
  if (isDeclarationName(node)) return;
  const sym = checker.getSymbolAtLocation(node);
  if (!sym) return;
  const resolved =
    sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
  const itemId = symbolToItem.get(resolved);
  if (itemId === undefined) return;
  refs.push({
    file: sourceFile.fileName,
    line: lineOf(sourceFile, node),
    from: moduleId,
    holder,
    item: itemId,
    copies: computeCopies(node),
  });
}

function addItem(
  items: Item[],
  nodeToItem: Map<ts.Node, ItemId>,
  symbolToItem: Map<ts.Symbol, ItemId>,
  checker: ts.TypeChecker,
  kind: ItemKind,
  name: string,
  node: ts.Node,
  sourceFile: ts.SourceFile,
  moduleId: ModuleId,
  parent: ItemId | null,
  exported: boolean,
): ItemId {
  const id = items.length;
  items.push({
    id,
    kind,
    name,
    owner: moduleId,
    parent,
    file: sourceFile.fileName,
    line: lineOf(sourceFile, node),
    exported,
  });
  nodeToItem.set(node, id);
  const nameNode = (
    node as {
      name?: ts.Node;
    }
  ).name;
  if (nameNode) {
    const sym = checker.getSymbolAtLocation(nameNode);
    if (sym) symbolToItem.set(sym, id);
  }
  return id;
}

function classifyDeclaration(node: ts.Node): ItemKind | null {
  if (
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node)
  ) {
    return "type";
  }
  if (ts.isFunctionDeclaration(node)) return "function";
  if (
    ts.isMethodDeclaration(node) ||
    ts.isMethodSignature(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  ) {
    return "function";
  }
  // Class properties are fields. Interface members and type-alias members are not.
  if (ts.isPropertyDeclaration(node)) return "field";
  return null;
}

function isExported(node: ts.Node): boolean {
  const flags = ts.getCombinedModifierFlags(node as ts.Declaration);
  return (flags & ts.ModifierFlags.Export) !== 0;
}

function nameOf(node: ts.Node): string | null {
  const n = (
    node as {
      name?: ts.Node;
    }
  ).name;
  if (!n) return null;
  if (ts.isIdentifier(n)) return n.text;
  if (ts.isLiteralExpression(n)) {
    return String((n as ts.LiteralExpression).text);
  }
  return null;
}

function isDeclarationName(node: ts.Identifier): boolean {
  const parentNode = node.parent;
  if (parentNode === undefined) throw new Error("identifier has no parent");
  return hasDeclarationName(parentNode) && parentNode.name === node;
}

function hasDeclarationName(
  node: ts.Node,
): node is ts.Node & { readonly name: ts.Node } {
  if (ts.isClassDeclaration(node)) return true;
  if (ts.isInterfaceDeclaration(node)) return true;
  if (ts.isTypeAliasDeclaration(node)) return true;
  if (ts.isEnumDeclaration(node)) return true;
  if (ts.isFunctionDeclaration(node)) return true;
  if (ts.isMethodDeclaration(node)) return true;
  if (ts.isMethodSignature(node)) return true;
  if (ts.isPropertyDeclaration(node)) return true;
  if (ts.isGetAccessorDeclaration(node)) return true;
  if (ts.isSetAccessorDeclaration(node)) return true;
  return ts.isVariableDeclaration(node);
}

function lineOf(sourceFile: ts.SourceFile, node: ts.Node): number {
  return ts.getLineAndCharacterOfPosition(sourceFile, node.getStart()).line + 1;
}
