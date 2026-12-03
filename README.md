# deslop-please-ts

`deslop-please-ts` lints a TypeScript project for architectural sloppiness. You use it when you want a check that a module stays deep and its interface stays narrow.

The package is private in this workspace. The command-line interface (CLI) reads a `tsconfig.json` project through the TypeScript compiler application programming interface (API). A module is one source file. A directory only groups files. That definition is in [GLOSSARY.md](GLOSSARY.md). The comparison with the Rust linter is in [the compiler API research note](docs/research/ts-compiler-api-model.md).

The sample under `src/packages/todo-app/` is a fixture. [AGENTS.md](AGENTS.md) names the product as the CLI in `src/cli.ts`.

## Run the sample

You need [Bun](https://bun.sh) 1.4.5. `package.json` sets `"packageManager": "bun@1.4.5"`. From this directory, after `bun install` at the repository root, lint the sample fixture:

```bash
bun run deslop tests/fixtures/sample
```

The linter writes this to stdout and the script exits 1:

```text
error[field-leak]: `items` is known outside its module in 1 place(s)
  --> helper.ts:2:1
  = note: owner: helper.ts
  = note: used at main.ts:5
deslop-please-ts: 1 errors, well done!
```

`main.ts` reads `items` on the `Store` that `helper.ts` owns. A clean project writes nothing and exits 0. Bad input or an internal error exits 2. Those codes are in `usage()` in `src/cli.ts`.

## Common commands

`bun run deslop` runs `bun bin/deslop.ts`. The path argument defaults to the current directory.

```bash
bun run deslop .
bun run deslop . --model
bun run deslop . --held-in-mind 10
bun run deslop . --max-lines 500
bun run deslop --help
```

`--model` prints the extracted model and exits 0. `--held-in-mind` sets the threshold for tangles, shallow modules, and wide directories. The default is 7. `--max-lines` sets the long-file threshold. The default is 300. Both defaults are `DEFAULT_OPTIONS` in `src/lint.ts`. Why those numbers were chosen is in [the threshold research note](docs/research/lint-thresholds.md).

## The six checks

`CHECKS` in `src/lint.ts` is the full list. Each check reads one model:

- `module-cycle`: two or more modules form an import cycle, or one module imports itself. Type-only imports are skipped. A dynamic `import()` counts as an edge.
- `tangle`: items reference each other across at least two modules, and the group is larger than the held-in-mind limit.
- `field-leak`: code outside the owning file reads or writes a class field.
- `shallow-module`: one caller learns more exports of one module than the held-in-mind limit.
- `wide-directory`: a directory other than the project root has more direct children than the held-in-mind limit.
- `long-file`: a source file has more physical lines than the line limit. Test files, spec files, files under `__tests__`, and `.d.ts` files are skipped.

## Develop

`bun run vet` runs `scripts/vet.ts`. The first step is `bun run fmt`, which writes formatting. Later steps are `audit`, `typecheck`, `lint`, `lint:boundaries`, `rule-validator`, `stepdown`, `crap4ts`, `mutate4ts`, and `test`. A failing step is printed. A passing run prints nothing unless you pass `--json`.

`.githooks/pre-commit` formats staged source files, stages those changes, and runs `bun run ratchet:check`. Git runs that file only when `core.hooksPath` points at `.githooks`. The setup is in [the compliance ratchet note](docs/compliance-ratchet.md).

[![CI](https://github.com/graffhyrum/deslop-please-ts/actions/workflows/ci.yml/badge.svg)](https://github.com/graffhyrum/deslop-please-ts/actions/workflows/ci.yml)
[![Bun](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?logo=bun)](https://bun.sh)
