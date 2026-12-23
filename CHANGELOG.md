# @graffhyrum/deslop-please-ts

## 1.2.1

### Patch Changes

- 4b571d1: Precompute O(1) `itemById` and `moduleById` indexes in `composeModel`, unify Tarjan strongly connected component detection in `src/lint/graph.ts`, and split `src/lint.test.ts` into per-check test files.

## 1.2.0

### Minor Changes

- a70aa05: Add a cancellable parallel gate engine with structured step outcomes and terminal reporting.
- 8c799c2: Document the nine-step parallel vet gate and ad-hoc mutation testing.
- f1954b5: Run nine vet checks with independent gates in parallel, coverage-gated crap4ts, and mutation testing as an ad-hoc script.

### Patch Changes

- f33f413: Include the new vet gate sources in formatting, coverage, and stepdown configuration.

## 1.1.0

### Minor Changes

- bd8a05a: Add the compliance ratchet tooling and documentation.
  ---

### Patch Changes

- bd8a05a: Move the process launch out of the test body in src/index.test.ts.
  ---
- bd8a05a: Configure oxlint with the landmines plugin and remove the verify-todo skill.
  ---
- 8b8aa4c: Upgrade TypeScript, Changesets, landmines, dependency-cruiser, oxlint, and oxlint-tsgolint.

## 1.0.0

### Major Changes

- Graduate the standalone package from 0.4.0 to 1.0.0 and publish it as `@graffhyrum/deslop-please-ts`.
- Replace the quality gate with ten steps: format, audit, typecheck, type-aware lint, coverage, stepdown-rule analyze, rule-validator, crap4ts, this repository's local CLI, and mutate4ts on the product source.
- Publish from a `v*` tag with npm Trusted Publishing. Stage files for the pre-commit gates with `@graffhyrum/file-selector`.
- Treat class properties as fields. Interface members and type-alias members are not fields.

## 0.4.0

### Minor Changes

- df8fa3a: Add the TypeScript architecture linter package to the monorepo workspaces and root vet gates.

## 0.3.0

### Minor Changes

- b3bbb8e: Replace the init CLI with a clone-and-vet project template. Add a quiet quality gate: bun fmt, bun check, oxlint, rule-validator, stepdown-rule, crap4ts, and a coverage threshold.
- e24a05a: Expand the template with a Bun + vanilla TS multi-tenant web todo app.

### Patch Changes

- 3f81280: Add mutate4ts to the quality gate and normalize quality gate dependency keys.
- 7234ef8: Pin mutate4ts to the v1.0.0 tag instead of main.
- 4d1e7b6: Bump rule-validator to v1.2.0 and add bun audit to the quality gate.

## 0.2.0

### Minor Changes

- 371dc8e: Add comprehensive project documentation including README with setup instructions, commands, and code style guidelines, plus AGENTS.md for AI development assistant best practices.
- 371dc8e: Add main entry point file with Bun "Hello World" example and corresponding unit test.

### Patch Changes

- cde6f86: Initial TypeScript toolchain configuration with Bun runtime, Biome linter, and strict TypeScript settings.
- cde6f86: Add arkenv environment configuration and custom rule validator for enforcing code style guidelines.
- 371dc8e: Configure Husky for git hooks with pre-commit validation using fastvet. Set up Changesets for version management.
