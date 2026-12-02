# deslop-please-ts

deslop-please-ts lints a TypeScript project for six architectural sloppiness checks. The checks are module cycles, tangles, field leaks, shallow modules, wide directories, and long files. A module is one source file. A directory is not a module.

You give deslop-please-ts a directory that contains a `tsconfig.json`. deslop-please-ts uses the TypeScript compiler API to load that config. It reads the source files from that config. It omits declaration files and files inside `node_modules`.

Each error names a file, a line, and a column. The process exits 0 when it finds nothing, 1 when it finds errors, and 2 when it cannot read the project.

deslop-please-ts is a TypeScript port of [deslop-please](https://github.com/deterministic-machines/deslop-please). The app in `src/packages/todo-app/` is a sample, and that app is not deslop-please-ts.

[![CI](https://github.com/graffhyrum/deslop-please-ts/actions/workflows/ci.yml/badge.svg)](https://github.com/graffhyrum/deslop-please-ts/actions/workflows/ci.yml)

## Install

Install [Bun](https://bun.sh) 1.4.5 before you clone. The `packageManager` field in `package.json` pins 1.4.5. The workflow in `.github/workflows/ci.yml` installs Bun 1.4.4.

The package is private. You run deslop-please-ts from a clone.

## Quickstart

Clone the repository, install dependencies, and lint the sample fixture:

```bash
git clone https://github.com/graffhyrum/deslop-please-ts.git
cd deslop-please-ts
bun install
bun run deslop tests/fixtures/sample
```

The sample fixture has one field leak. Stdout is:

```text
error[field-leak]: `items` is known outside its module in 1 place(s)
  --> helper.ts:2:1
  = note: owner: helper.ts
  = note: used at main.ts:5
deslop-please-ts: 1 errors, well done!
```

The process exits 1. With Bun 1.4.5, stderr contains `$ bun bin/deslop.ts tests/fixtures/sample`. Bun then prints `error: script "deslop" exited with code 1` because the exit code is not 0.

Run the clean fixture:

```bash
bun run deslop tests/fixtures/clean
```

Stdout is empty and the process exits 0. Bun still prints the script line on stderr.

If deslop-please-ts cannot find a `tsconfig.json`, it writes a line to stderr and exits 2. The line starts with `deslop-please-ts: no tsconfig.json found under` and ends with the path you passed.

## Common commands

Run these commands from the repository root:

```bash
bun run deslop
bun run deslop . --model
bun run deslop . --held-in-mind 10
bun run deslop . --max-lines 500
bun run deslop --help
```

The commands do the following:

- `bun run deslop` lints the current directory. In this repository, that command exits 0 and writes nothing to stdout.
- `bun run deslop . --model` prints the extracted model and does not lint.
- `bun run deslop . --held-in-mind 10` sets the `tangle`, `shallow-module`, and `wide-directory` limit to 10. The default is 7.
- `bun run deslop . --max-lines 500` sets the `long-file` limit to 500. The default is 300.
- `bun run deslop --help` prints every option and the exit codes.

## What each check flags

The check functions are in [`src/lint.ts`](src/lint.ts). The model they read is the `Model` type in [`src/model.ts`](src/model.ts). The reason for the defaults of 7 and 300 is in [the lint threshold research](docs/research/lint-thresholds.md).

Each row is one check:

| Check            | What it flags                                                                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `module-cycle`   | A cycle among value imports. An `import type` declaration does not count. An `export type` re-export does not count. A string-literal `import()` counts. A value import from a file to itself counts. |
| `tangle`         | Recorded declarations that refer to each other across at least two files. Methods and fields count as their own declarations. The group is larger than the held-in-mind limit.                        |
| `field-leak`     | A class property that another file refers to. Interface members and type-alias members are not fields.                                                                                                |
| `shallow-module` | One file refers to more exported declarations of a second file than the held-in-mind limit.                                                                                                           |
| `wide-directory` | A directory has more direct child names than the held-in-mind limit. Those names come from included source paths. `wide-directory` does not check the project root.                                   |
| `long-file`      | A source file has more lines than the `--max-lines` limit.                                                                                                                                            |

deslop-please-ts skips a file when any path segment is `node_modules`, `dist`, `coverage`, `build`, `.git`, `scripts`, or `todo-app`. It also skips a path segment of two or more characters that starts with `.`. The sample app path includes `todo-app`, so a lint of this repository skips that app.

A test file ends in `.test.ts` or `.spec.ts`, or it is under `__tests__/`. `field-leak` skips a use when the use or the property declaration is in a test file. `shallow-module` skips a caller and owner pair when either file is a test file. `long-file` skips a test file.

`long-file` skips a file whose base name is `cli.ts`, `lint.ts`, or `model.ts`. `field-leak` skips a property declared in a file with one of those base names. The model omits declaration files.

`module-cycle` and `tangle` follow [`src/lint.ts`](src/lint.ts). They do not follow [GLOSSARY.md](GLOSSARY.md). [Issue 11](https://github.com/graffhyrum/deslop-please-ts/issues/11) tracks that gap.

## Work on this repo

Run these commands from the repository root:

```bash
bun run dev
bun run build
bun run test
bun run test src/cli.test.ts
bun run typecheck
bun run lint
bun run fmt
bun run vet
```

The scripts behave as follows:

- `bun run dev` runs `bin/deslop.ts` under `bun --watch`.
- `bun run build` writes a Node bundle at `dist/deslop.js`.
- `bun run test` runs the tests. `bun run test src/cli.test.ts` runs that file.
- `bun run typecheck` runs `bun check`.
- `bun run lint` runs oxlint with `--type-aware`.
- `bun run fmt` formats files with `bun fmt`.
- `bun run vet` runs the steps in [`scripts/vet.ts`](scripts/vet.ts).

`bun run vet` and the ratchet are described in [the compliance ratchet doc](docs/compliance-ratchet.md). Repository rules are in [AGENTS.md](AGENTS.md). The other scripts are in [`package.json`](package.json).

## License

MIT. The terms are in [LICENSE](LICENSE).
