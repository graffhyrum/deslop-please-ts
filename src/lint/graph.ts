export function stronglyConnectedComponentsFromNeighbours(
  nodes: readonly number[],
  neighboursOf: (node: number) => Iterable<number>,
): number[][] {
  const adjacency = new Map<number, number[]>();
  for (const node of nodes) {
    adjacency.set(node, [...neighboursOf(node)]);
  }
  return stronglyConnectedComponents(nodes, adjacency);
}

export function stronglyConnectedComponents(
  nodes: readonly number[],
  adjacency: ReadonlyMap<number, readonly number[]>,
): number[][] {
  const index = new Map<number, number>();
  const low = new Map<number, number>();
  const onStack = new Set<number>();
  const stack: number[] = [];
  const result: number[][] = [];
  let counter = nodes.length;

  function visit(v: number): void {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of adjacency.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        const after = low.get(w);
        if (after !== undefined) tighten(low, v, after);
      } else if (onStack.has(w)) {
        const seen = index.get(w);
        if (seen !== undefined) tighten(low, v, seen);
      }
    }
    if (low.get(v) === index.get(v)) popComponent(v, stack, onStack, result);
  }

  for (const v of nodes) {
    if (!index.has(v)) visit(v);
  }
  return result;
}

function tighten(low: Map<number, number>, v: number, next: number): void {
  const current = low.get(v);
  if (current === undefined) return;
  low.set(v, Math.min(current, next));
}

function popComponent(
  v: number,
  stack: number[],
  onStack: Set<number>,
  result: number[][],
): void {
  const component: number[] = [];
  while (true) {
    const w = stack.pop();
    if (w === undefined) break;
    onStack.delete(w);
    component.push(w);
    if (w === v) break;
  }
  result.push(component);
}
