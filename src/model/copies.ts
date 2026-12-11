import * as ts from "typescript";

const ASSIGNMENT_OPS = new Set<number>([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.PlusEqualsToken,
  ts.SyntaxKind.MinusEqualsToken,
  ts.SyntaxKind.AsteriskEqualsToken,
  ts.SyntaxKind.SlashEqualsToken,
  ts.SyntaxKind.PercentEqualsToken,
]);

export function computeCopies(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (parent === undefined) throw new Error("identifier has no parent");
  const accessNode =
    ts.isPropertyAccessExpression(parent) && parent.name === node
      ? parent
      : ts.isElementAccessExpression(parent) &&
          parent.argumentExpression === node
        ? parent
        : node;
  const container = accessNode.parent;
  if (
    ts.isBinaryExpression(container) &&
    container.left === accessNode &&
    isAssignmentOp(container.operatorToken.kind)
  ) {
    return false;
  }
  if (
    (ts.isPropertyAccessExpression(container) ||
      ts.isElementAccessExpression(container)) &&
    container.expression === accessNode
  ) {
    return false;
  }
  return true;
}

function isAssignmentOp(kind: number): boolean {
  return ASSIGNMENT_OPS.has(kind);
}
