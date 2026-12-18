export type Check =
  | "module-cycle"
  | "tangle"
  | "field-leak"
  | "shallow-module"
  | "wide-directory"
  | "long-file";

export type Diagnostic = {
  readonly code: Check;
  readonly message: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly notes: readonly string[];
};

export type LintOptions = {
  readonly heldInMind: number;
  readonly maxLines: number;
  readonly excluded: readonly string[];
};

export const DEFAULT_OPTIONS: LintOptions = {
  heldInMind: 7,
  maxLines: 300,
  excluded: ["node_modules", "dist", "coverage", "build", ".git"],
};

export const CHECKS: readonly Check[] = [
  "module-cycle",
  "tangle",
  "field-leak",
  "shallow-module",
  "wide-directory",
  "long-file",
];
