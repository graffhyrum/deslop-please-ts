<div align="center">

```
██████╗ ██████╗ ██╗      ██████╗ ██╗   ██╗███████╗████████╗███████╗
██╔══██╗██╔═══██╗██║     ██╔═══██╗██║   ██║██╔════╝╚══██╔══╝██╔════╝
██║  ██║██║   ██║██║     ██║   ██║██║   ██║█████╗     ██║   ███████╗
██║  ██║██║   ██║██║     ██║   ██║██║   ██║██╔══╝     ██║   ╚════██║
██████╔╝╚██████╔╝███████╗╚██████╔╝╚██████╔╝███████╗   ██║   ███████║
╚═════╝  ╚═════╝ ╚══════╝ ╚═════╝  ╚═════╝ ╚══════╝   ╚═╝   ╚══════╝    PLEASE TS
```

[![Bun 1.4.5](https://img.shields.io/badge/Bun-1.4.5-f9f1e1?logo=bun)](https://bun.sh)
[![npm](https://img.shields.io/badge/npm-%40graffhyrum%2Fdeslop-please-ts-cb3837)](https://www.npmjs.com/package/@graffhyrum/deslop-please-ts)

**An opinionated TypeScript linter for deep modules and narrow interfaces.**

[Quick example](#quick-example) · [The six checks](#the-six-checks) · [Flags](#common-commands) · [Develop](#develop) · [FAQ](#faq)

</div>

## TL;DR

**The problem.** A codebase can be lint-clean and still be architecturally sloppy: modules too shallow to hide anything, fields leaking across files, tangles that span modules, import cycles, and files nobody can hold in their head. Those are properties of the whole program, not of one line.

**The solution.** `deslop-please-ts` reads a `tsconfig.json` project through the TypeScript compiler API, builds a model of its modules, and runs six whole-program checks. A module is one source file; a directory only groups files. That definition is in [GLOSSARY.md](GLOSSARY.md).

**Why use deslop-please-ts?**

| Feature                  | What you get                                                                                                                                    |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Six architectural checks | Cycles, tangles, field leaks, shallow modules, wide directories, long files                                                                     |
| Whole-program model      | Built from the TypeScript compiler API, not from text matching — see the [compiler API research note](docs/research/ts-compiler-api-model.md)   |
| Tunable thresholds       | `--held-in-mind` (default 7) and `--max-lines` (default 300), explained in the [threshold research note](docs/research/lint-thresholds.md)      |
| Model inspection         | `--model` prints the extracted model and exits 0                                                                                                |
| Quiet success            | A clean project writes nothing and exits 0                                                                                                      |
| Ratchet support          | `.githooks/pre-commit` plus `ratchet:check` keep existing findings from growing — see the [compliance ratchet note](docs/compliance-ratchet.md) |

## Quick example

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

`main.ts` reads `items` on the `Store` that `helper.ts` owns. Now try the other commands:

```bash
bun run deslop .                       # lint the current directory
bun run deslop . --model               # print the extracted model, exit 0
bun run deslop . --held-in-mind 10     # raise the tangle/shallow/wide threshold
bun run deslop . --max-lines 500       # raise the long-file threshold
bun run deslop --help                  # show flags
```

A clean project writes nothing and exits 0. Bad input or an internal error exits 2 — see `usage()` in [src/cli.ts](src/cli.ts).

## Design philosophy

1. **A module is a file, not a folder.** Directories only group files. This keeps "how many things do I need to hold in mind" grounded in a unit the compiler actually sees.
2. **Model first, checks second.** Each of the six checks reads one extracted model, so findings come from the same source of truth rather than six independent parsers.
3. **Opinionated defaults, visible knobs.** The numbers 7 and 300 are defaults, not laws. Both are overridable and justified in [the threshold research note](docs/research/lint-thresholds.md).
4. **Quiet on success.** No "all good" noise on a clean run; findings are the only output.
5. **Ratchet, don't boilerplate.** The compliance ratchet prevents new violations without demanding a big-bang cleanup — see [docs/compliance-ratchet.md](docs/compliance-ratchet.md).

## Comparison with alternatives

| Tool                        | What it checks                             | Trade-off vs deslop-please-ts                                                                                                    |
| --------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| ESLint / oxlint             | Syntax, style, and local rules             | Fast and precise per file, but does not model cross-module structure like field leaks or tangles                                 |
| `dependency-cruiser`        | Import graph rules and boundary violations | Strong on dependency structure; deslop adds module-shape checks (shallow modules, wide directories, long files)                  |
| TypeScript compiler (`tsc`) | Types                                      | Type-correct code can still have cycles, leaks, and shallow modules; deslop reads the compiler's model to check those properties |
| `deslop-please-ts`          | Six whole-program architectural checks     | Opinionated and intentionally narrow — it is not a replacement for a type checker or a style linter                              |

## Installation

From the `ts-quality` repository root:

```bash
bun install
cd packages/deslop-please-ts
```

The `bin` is `bun bin/deslop.ts`; the testable logic lives in [src/cli.ts](src/cli.ts). `bun run deslop` is the scripted form. The package is published to npm as `@graffhyrum/deslop-please-ts`; GitHub release tarballs remain available as an install option.

## Quick start

1. `bun install` at the repository root.
2. `bun run deslop .` from this directory to lint the current `tsconfig.json` project.
3. Run `bun run deslop . --model` if you want to see what the compiler API extracted before judging findings.
4. Tune `--held-in-mind` or `--max-lines` to your team's tolerance, using the [threshold rationale](docs/research/lint-thresholds.md).
5. Wire `bun run ratchet:check` into your commit hook to stop findings from growing — see the [ratchet note](docs/compliance-ratchet.md).
6. `bun run vet` before you push. It is the same gate CI runs.

## The six checks

`CHECKS` in [src/lint.ts](src/lint.ts) is the full list. Each check reads one model:

| Check            | Fires when                                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `module-cycle`   | Two or more modules form an import cycle, or one module imports itself. Type-only imports are skipped; a dynamic `import()` counts as an edge. |
| `tangle`         | Items reference each other across at least two modules and the group is larger than the held-in-mind limit.                                    |
| `field-leak`     | Code outside the owning file reads or writes a class field.                                                                                    |
| `shallow-module` | One caller learns more exports of one module than the held-in-mind limit.                                                                      |
| `wide-directory` | A directory other than the project root has more direct children than the held-in-mind limit.                                                  |
| `long-file`      | A source file has more physical lines than the line limit. Test files, spec files, files under `__tests__`, and `.d.ts` files are skipped.     |

```text
tsconfig.json ──► TypeScript compiler API ──► model (modules, items, edges)
                                                    │
                                      ┌─────────────┼─────────────┐
                                      ▼             ▼             ▼
                                module-cycle    tangle      field-leak
                                shallow-module  wide-dir    long-file
                                      └─────────────┼─────────────┘
                                                    ▼
                                        findings → stdout + exit code
```

## Common commands

`bun run deslop` runs `bun bin/deslop.ts`. The path argument defaults to the current directory.

| Command                              | Effect                                                                           |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `bun run deslop .`                   | Lint the current project                                                         |
| `bun run deslop . --model`           | Print the extracted model and exit 0                                             |
| `bun run deslop . --held-in-mind 10` | Set the threshold for tangles, shallow modules, and wide directories (default 7) |
| `bun run deslop . --max-lines 500`   | Set the long-file threshold (default 300)                                        |
| `bun run deslop --help`              | Show flags                                                                       |

Both defaults are `DEFAULT_OPTIONS` in [src/lint.ts](src/lint.ts). The sample under `src/packages/todo-app/` is a fixture, not the product; [AGENTS.md](AGENTS.md) names the CLI as the product.

## Configuration

There is no separate config file; thresholds are flags. A typical gate in `package.json`:

```json
{
  "deslop": "bun bin/deslop.ts",
  "vet": "bun scripts/vet.ts"
}
```

The sample fixture is under `tests/fixtures/sample`; the larger example app used during development is under `src/packages/todo-app/`.

## Exit codes

| Code | Meaning                                 |
| ---- | --------------------------------------- |
| 0    | Clean project, or `--model`             |
| 1    | Findings found (as in the sample above) |
| 2    | Bad input or an internal error          |

These codes are defined in `usage()` in [src/cli.ts](src/cli.ts).

## Develop

`bun run vet` runs [scripts/vet.ts](scripts/vet.ts). Its first step is `bun run fmt`, which writes formatting. Later steps are `audit`, `typecheck`, `lint`, `lint:boundaries`, `rule-validator`, `stepdown`, `crap4ts`, `mutate4ts`, and `test`. Each step prints a `vet: <step> running` line before it starts, so slow steps such as `mutate4ts` are visible. The `mutate4ts` step targets `bun test src/packages/todo-app` because those are the only tests that exercise the mutated `store.ts` fixture; running the whole suite per mutant costs minutes. A failing step is printed in full; `--json` suppresses progress and emits one report line.

`.githooks/pre-commit` formats staged source files, stages those changes, and runs `bun run ratchet:check`. Git only runs that file when `core.hooksPath` points at `.githooks`; setup is in [the compliance ratchet note](docs/compliance-ratchet.md).

## Troubleshooting

| Symptom                                          | Fix                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `field-leak` on a field you expect to be private | The check reads usage across files in the model; confirm no other file reads or writes it, including via an accessor. |
| `module-cycle` you cannot see                    | A dynamic `import()` counts as an edge. Type-only imports are skipped, so a value import is the likely culprit.       |
| `tangle` / `shallow-module` on a small codebase  | Lower `--held-in-mind` is not the fix; inspect the group, then raise the threshold only if the design is intentional. |
| `long-file` on a test                            | Test files, spec files, `__tests__`, and `.d.ts` are skipped — check the filename/path matches that rule.             |
| Pre-commit hook does nothing                     | Set `git config core.hooksPath .githooks`; the hook file is only invoked when Git points at it.                       |

## Limitations

- Published to the public npm registry as `@graffhyrum/deslop-please-ts`.
- Reads a TypeScript project through its `tsconfig.json`; it is not a generic text linter.
- Thresholds are heuristics and will report findings on designs you may consider acceptable — tune them explicitly.
- `--model` is an inspection aid, not a stable API; its output is for humans.
- The module boundary is a source file; the tool does not model packages as modules.

## FAQ

**What is a "module" here?** One source file. A directory only groups files — see [GLOSSARY.md](GLOSSARY.md).

**Why does a clean run print nothing?** Quiet success is intentional. Only findings and `--model` produce output.

**Which numbers can I change?** `--held-in-mind` (default 7) affects tangles, shallow modules, and wide directories; `--max-lines` (default 300) affects long files. Rationale: [lint-thresholds.md](docs/research/lint-thresholds.md).

**Does it replace ESLint?** No. It checks whole-program architecture; use a style/syntax linter alongside it.

**What is the compliance ratchet?** A check that stops existing findings from growing so you can adopt the linter without a big-bang cleanup. See [docs/compliance-ratchet.md](docs/compliance-ratchet.md).

**Where do the sample files live?** `tests/fixtures/sample` for the CLI example; `src/packages/todo-app/` is a development fixture, not the shipped product.

## About Contributions

Issues and pull requests are welcome.
