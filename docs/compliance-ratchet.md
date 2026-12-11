# Quality gate

`bun run vet` is the completion gate. It runs every step in `scripts/vet.ts` and fails when any step fails. The order is:

1. `bun fmt`
2. `bun audit`
3. `bun check`
4. `bun lint --type-aware`
5. `AGENT=1 bun test --coverage`, with the 100% function and line threshold in `scripts/coverage-threshold.ts`
6. `stepdown-rule analyze` on `src/**/*.ts`, `scripts/**/*.ts`, `config.ts`, and `test-file.ts`
7. `rule-validator`
8. `crap4ts` against `coverage/lcov.info`
9. `bun bin/deslop.ts .` (this repository's local CLI)
10. `mutate4ts` on the product source

The compliance ratchet graduated at a zero baseline. `vet-ratchet.json` and the ratchet scripts are gone. Do not add a baseline that records surviving mutations or CRAP scores.

## Pre-commit

`bun install` sets `core.hooksPath` to `.githooks`. The hook is a Bun script. It asks `@graffhyrum/file-selector` for staged paths. An empty selection exits 0 and does not call a gate. A drift exit from file-selector aborts the commit. Staged files are passed to `rule-validator`, `stepdown-rule analyze`, `crap4ts`, and `mutate4ts` with `--files-from`.
