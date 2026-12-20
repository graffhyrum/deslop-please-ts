# Quality gate

`bun run vet` is the completion gate. It runs every step in `vet-steps.ts` and fails when any step fails. The order is:

1. `bun fmt`
2. `bun audit`
3. `bun check`
4. `bun lint --type-aware`
5. `AGENT=1 bun test --coverage`, with the 100% function and line threshold in `scripts/coverage-threshold.ts`
6. `stepdown-rule analyze` on `src/**/*.ts`, `scripts/**/*.ts`, `config.ts`, and `test-file.ts`
7. `rule-validator`
8. `crap4ts` against `coverage/lcov.info`
9. `bun bin/deslop.ts .` (this repository's local CLI)

Mutation testing is not part of the vet gate. Run it ad hoc with `bun run mutate4ts`, which mutates the product source and checks that the tests kill each mutant.

The compliance ratchet graduated at a zero baseline. `vet-ratchet.json` and the ratchet scripts are gone. Do not add a baseline that records surviving mutations or CRAP scores.

## Where the gate runs

The gate is front-loaded. Nothing in `.github/workflows` repeats it on a pull request. `.github/workflows/publish.yml` is the publish path: Node 26, Bun canary, `bun install --frozen-lockfile && bun run vet`, then `npm publish --provenance --access public` and a GitHub Release.

1. **Agent stop.** `.cursor/hooks.json` runs `bun run vet --quiet` when an agent turn ends.
2. **Pre-commit.** `bun install` sets `core.hooksPath` to `.githooks` when this directory is the git root, and skips that write when `.git` is absent. The hook reads `git status --porcelain=v1` and refuses a staged path that also has unstaged edits. It asks `@graffhyrum/file-selector --staged` for the staged paths. An empty selection exits 0. Otherwise it runs `bun fmt --check`, `oxlint --type-aware`, `stepdown-rule analyze`, and `rule-validator` on those paths.
3. **Pre-push and pre-merge-commit.** Both hooks run `bun run vet`.

Pre-commit records `{ timestamp, hook, durationMs, fileCount, exitCode, failedStep }`. The full-vet hooks record `{ timestamp, hook, durationMs, exitCode }`. Both append one JSON line to `.vet-metrics.jsonl`, which is gitignored.
