import { composeModel } from "../../model/query.ts";
import type {
  ImportEdge,
  Item,
  Model,
  ModuleInfo,
  Reference,
} from "../../model/types.ts";
import { runLints } from "../run.ts";
import { DEFAULT_OPTIONS, type Check } from "../types.ts";

export const LINT_TEST_ROOT = "/proj";

export function makeLintTestModel(
  overrides: Partial<Parameters<typeof composeModel>[0]> = {},
): Model {
  return composeModel({
    root: LINT_TEST_ROOT,
    modules: [],
    items: [],
    references: [],
    imports: [],
    ...overrides,
  });
}

export function lintModuleAt(id: number, name: string, lines = 1): ModuleInfo {
  return { id, path: `${LINT_TEST_ROOT}/${name}`, lines };
}

export function lintFunctionItem(
  id: number,
  owner: number,
  exported = false,
): Item {
  return {
    id,
    kind: "function",
    name: `fn${id}`,
    owner,
    parent: null,
    file: `${LINT_TEST_ROOT}/lib.ts`,
    line: id + 1,
    exported,
  };
}

export function lintRef(
  from: number,
  holder: number | null,
  item: number,
): Reference {
  return {
    file: `${LINT_TEST_ROOT}/app.ts`,
    line: 1,
    from,
    holder,
    item,
    copies: true,
  };
}

export function lintImportEdge(
  from: number,
  to: number,
  typeOnly = false,
): ImportEdge {
  return { from, to, typeOnly, dynamic: false };
}

export function lintCodes(model: Model): Check[] {
  return runLints(model, DEFAULT_OPTIONS).map((d) => d.code);
}
