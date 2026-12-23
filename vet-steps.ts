export type VetStep = {
  readonly id: string;
  readonly label: string;
  readonly argv: readonly string[];
  readonly rule: string;
  readonly fix: string;
  readonly kind: "prepare" | "concurrent";
  readonly after?: readonly string[];
  readonly failureOutput?: "complete";
};

// Nine gates. fmt prepares serially; independent checks overlap; crap4ts waits
// for the coverage test. Mutation testing runs ad hoc via bun run mutate4ts.
export const steps: readonly VetStep[] = [
  {
    id: "fmt",
    label: "fmt",
    kind: "prepare",
    argv: ["bun", "run", "fmt"],
    rule: "Every file is formatted before the checks run.",
    fix: "Fix the parse error the formatter reports, then rerun vet.",
  },
  {
    id: "audit",
    label: "audit",
    kind: "concurrent",
    argv: ["bun", "audit"],
    rule: "Dependencies have no known vulnerabilities.",
    fix: "Upgrade or replace the dependency bun audit reports.",
  },
  {
    id: "typecheck",
    label: "typecheck",
    kind: "concurrent",
    argv: ["bun", "run", "typecheck"],
    rule: "Strict TypeScript type-checking passes.",
    fix: "Correct the type error bun check reports.",
  },
  {
    id: "lint",
    label: "lint",
    kind: "concurrent",
    argv: ["bun", "run", "lint"],
    rule: "oxlint reports no type-aware violations.",
    fix: "Correct the finding oxlint reports.",
  },
  {
    id: "test",
    label: "test",
    kind: "concurrent",
    argv: ["bun", "run", "test:coverage"],
    rule: "All tests pass with full coverage on gated files.",
    fix: "Fix the failing test or cover the uncovered function or line.",
  },
  {
    id: "stepdown",
    label: "stepdown",
    kind: "concurrent",
    argv: ["bun", "run", "stepdown"],
    rule: "Source declarations follow the stepdown rule.",
    fix: "Reorder the declarations stepdown-rule reports.",
  },
  {
    id: "rule-validator",
    label: "rule-validator",
    kind: "concurrent",
    argv: ["bun", "run", "rule-validator"],
    rule: "Custom rv/* rules from @graffhyrum/rule-validator pass.",
    fix: "Fix the rv/* finding bun lint reports.",
  },
  {
    id: "crap4ts",
    label: "crap4ts",
    kind: "concurrent",
    after: ["test"],
    argv: ["bun", "run", "crap4ts"],
    rule: "Coverage clears the crap4ts complexity threshold.",
    fix: "Reduce complexity or add tests for the functions crap4ts reports.",
  },
  {
    id: "deslop",
    label: "deslop",
    kind: "concurrent",
    argv: ["bun", "bin/deslop.ts", "."],
    rule: "The linter passes on this repo's own non-exempt source.",
    fix: "Split the reported module so it stays within the architectural limits.",
  },
];
