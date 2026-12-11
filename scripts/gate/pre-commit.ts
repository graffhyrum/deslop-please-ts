import { type } from "arktype";
import { capture, type Capture } from "../capture.ts";
import { isTestFile } from "../../test-file.ts";
import { groupsFor, PRODUCT_FILES } from "./mutate-gate.ts";

const Selection = type({
  schema: "string",
  files: "string[]",
  renames: type({ from: "string", to: "string" }).array(),
  deletes: "string[]",
});

export type Rename = {
  readonly from: string;
  readonly to: string;
};

export type GateCommand = {
  readonly label: string;
  readonly argv: readonly string[];
};

const FORMAT_SUFFIXES = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".json",
  ".md",
  ".css",
  ".html",
] as const;

const SOURCE_SUFFIXES = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mts",
  ".cts",
  ".mjs",
  ".cjs",
] as const;

if (import.meta.main) {
  process.exit(await runPreCommit());
}

export async function runPreCommit(): Promise<number> {
  const selected = await selectStaged();
  if (!selected.ok) return selected.code;
  if (selected.files.length === 0) return 0;
  const formatted = await formatStaged(formatTargets(selected.files));
  if (formatted !== 0) return formatted;
  return runFileGates(selected.files, selected.renames);
}

export function formatTargets(files: readonly string[]): readonly string[] {
  return files.filter((file) =>
    FORMAT_SUFFIXES.some((suffix) => file.endsWith(suffix)),
  );
}

export function commandsFor(
  filesPath: string,
  renamesPath: string | undefined,
): readonly GateCommand[] {
  const renames =
    renamesPath === undefined ? [] : ["--renames-from", renamesPath];
  return [
    {
      label: "rule-validator",
      argv: ["rule-validator", "--files-from", filesPath, ...renames],
    },
    {
      label: "stepdown",
      argv: ["stepdown-rule", "analyze", "--files-from", filesPath, ...renames],
    },
  ];
}

type Selected =
  | {
      readonly ok: true;
      readonly files: readonly string[];
      readonly renames: readonly Rename[];
    }
  | { readonly ok: false; readonly code: number };

async function selectStaged(): Promise<Selected> {
  const result = await capture([
    "file-selector",
    "--staged",
    "--format",
    "json",
  ]);
  if (result.exitCode !== 0) {
    writeCapture(result);
    return { ok: false, code: result.exitCode };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`pre-commit: ${message}\n`);
    return { ok: false, code: 2 };
  }
  const selection = Selection(parsed);
  if (selection instanceof type.errors) {
    process.stderr.write(`pre-commit: ${selection.summary}\n`);
    return { ok: false, code: 2 };
  }
  return { ok: true, files: selection.files, renames: selection.renames };
}

async function formatStaged(files: readonly string[]): Promise<number> {
  if (files.length === 0) return 0;
  const formatted = await capture([
    "bun",
    "fmt",
    "--no-script",
    "--",
    ...files,
  ]);
  if (formatted.exitCode !== 0) {
    writeCapture(formatted);
    return formatted.exitCode;
  }
  const added = await capture(["git", "add", "--", ...files]);
  if (added.exitCode !== 0) writeCapture(added);
  return added.exitCode;
}

async function runFileGates(
  files: readonly string[],
  renames: readonly Rename[],
): Promise<number> {
  const sources = sourceTargets(files);
  if (sources.length > 0) {
    const code = await runListed("sources", sources, renames, commandsFor);
    if (code !== 0) return code;
  }
  const crap = crapTargets(files);
  if (crap.length > 0) {
    const covered = await ensureCoverage();
    if (covered !== 0) return covered;
    const code = await runListed("crap4ts", crap, renames, crapCommand);
    if (code !== 0) return code;
  }
  const mutate = mutateTargets(files);
  if (mutate.length === 0) return 0;
  for (const group of groupsFor(mutate)) {
    const code = await runListed(
      group.label,
      group.files,
      renames,
      (filesPath, renamesPath) =>
        mutateCommand(group.testCommand, filesPath, renamesPath),
    );
    if (code !== 0) return code;
  }
  return 0;
}

export function sourceTargets(files: readonly string[]): readonly string[] {
  return files.filter((file) =>
    SOURCE_SUFFIXES.some((suffix) => file.endsWith(suffix)),
  );
}

export function crapTargets(files: readonly string[]): readonly string[] {
  return files.filter((file) => {
    if (!file.startsWith("src/")) return false;
    if (!file.endsWith(".ts") && !file.endsWith(".tsx")) return false;
    if (isTestFile(file)) return false;
    return file !== "src/packages/todo-app/client.ts";
  });
}

export function mutateTargets(files: readonly string[]): readonly string[] {
  const product = new Set(PRODUCT_FILES);
  return files.filter((file) => product.has(file));
}

function crapCommand(
  filesPath: string,
  renamesPath: string | undefined,
): readonly GateCommand[] {
  const renames =
    renamesPath === undefined ? [] : ["--renames-from", renamesPath];
  return [
    {
      label: "crap4ts",
      argv: [
        "crap4ts",
        "--files-from",
        filesPath,
        "-c",
        "coverage/lcov.info",
        "-f",
        "lcov",
        "--quiet",
        ...renames,
      ],
    },
  ];
}

function mutateCommand(
  testCommand: string,
  filesPath: string,
  renamesPath: string | undefined,
): readonly GateCommand[] {
  const renames =
    renamesPath === undefined ? [] : ["--renames-from", renamesPath];
  return [
    {
      label: "mutate4ts",
      argv: [
        "mutate4ts",
        "--files-from",
        filesPath,
        "--test-command",
        testCommand,
        ...renames,
      ],
    },
  ];
}

async function ensureCoverage(): Promise<number> {
  if (await Bun.file("coverage/lcov.info").exists()) return 0;
  const result = await capture(["bun", "run", "test:coverage"]);
  if (result.exitCode !== 0) writeCapture(result);
  return result.exitCode;
}

async function runListed(
  label: string,
  files: readonly string[],
  renames: readonly Rename[],
  build: (
    filesPath: string,
    renamesPath: string | undefined,
  ) => readonly GateCommand[],
): Promise<number> {
  const id = `${process.pid}-${crypto.randomUUID()}`;
  const filesPath = `/tmp/deslop-${label}-${id}.txt`;
  const renamesPath =
    renames.length === 0 ? undefined : `/tmp/deslop-${label}-renames-${id}.txt`;
  await Bun.write(filesPath, `${files.join("\n")}\n`);
  if (renamesPath !== undefined) {
    const body = renames
      .map((rename) => `${rename.from}\t${rename.to}`)
      .join("\n");
    await Bun.write(renamesPath, `${body}\n`);
  }
  try {
    return await runCommands(build(filesPath, renamesPath));
  } finally {
    await Bun.file(filesPath).unlink();
    if (renamesPath !== undefined) await Bun.file(renamesPath).unlink();
  }
}

async function runCommands(commands: readonly GateCommand[]): Promise<number> {
  for (const command of commands) {
    process.stderr.write(`pre-commit: ${command.label}\n`);
    const result = await capture(command.argv);
    if (result.exitCode === 0) continue;
    writeCapture(result);
    return result.exitCode;
  }
  return 0;
}

function writeCapture(result: Capture): void {
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
}
