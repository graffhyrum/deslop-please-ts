export const ITEM_KINDS = [
  "module",
  "type",
  "function",
  "field",
  "constant",
  "other",
] as const;

export type ModuleId = number;
export type ItemId = number;
export type ItemKind = (typeof ITEM_KINDS)[number];

export type ModuleInfo = {
  readonly id: ModuleId;
  readonly path: string;
  readonly lines: number;
};

export type Item = {
  readonly id: ItemId;
  readonly kind: ItemKind;
  readonly name: string;
  readonly owner: ModuleId;
  readonly parent: ItemId | null;
  readonly file: string;
  readonly line: number;
  readonly exported: boolean;
};

export type Reference = {
  readonly file: string;
  readonly line: number;
  readonly from: ModuleId;
  readonly holder: ItemId | null;
  readonly item: ItemId;
  readonly copies: boolean;
};

export type ImportEdge = {
  readonly from: ModuleId;
  readonly to: ModuleId;
  readonly typeOnly: boolean;
  readonly dynamic: boolean;
};

export type Model = {
  readonly root: string;
  readonly modules: readonly ModuleInfo[];
  readonly items: readonly Item[];
  readonly references: readonly Reference[];
  readonly imports: readonly ImportEdge[];
  readonly moduleById: ReadonlyMap<ModuleId, ModuleInfo>;
  readonly itemById: ReadonlyMap<ItemId, Item>;
};
