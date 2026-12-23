import type {
  Item,
  ItemId,
  Model,
  ModuleId,
  ModuleInfo,
  ImportEdge,
  Reference,
} from "./types.ts";

export type ModelBody = {
  readonly root: string;
  readonly modules: readonly ModuleInfo[];
  readonly items: readonly Item[];
  readonly references: readonly Reference[];
  readonly imports: readonly ImportEdge[];
};

export function composeModel(body: ModelBody): Model {
  return {
    ...body,
    moduleById: indexModules(body.modules),
    itemById: indexItems(body.items),
  };
}

export function moduleAt(model: Model, id: ModuleId): ModuleInfo | undefined {
  return model.moduleById.get(id);
}

export function itemAt(model: Model, id: ItemId): Item | undefined {
  return model.itemById.get(id);
}

function indexModules(
  modules: readonly ModuleInfo[],
): ReadonlyMap<ModuleId, ModuleInfo> {
  return new Map(modules.map((module) => [module.id, module]));
}

function indexItems(items: readonly Item[]): ReadonlyMap<ItemId, Item> {
  return new Map(items.map((item) => [item.id, item]));
}
