import { tmpdir } from "node:os";
import path from "node:path";
import { type } from "arktype";
import { capture, type Capture } from "../capture.ts";
import { appendMetric, type PreCommitMetric } from "./metrics.ts";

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

type Selected =
  | {
      readonly ok: true;
      readonly files: readonly string[];
      readonly renames: readonly Rename[];
    }
  | { readonly ok: false; readonly code: number };

type Outcome = {
  readonly exitCode: number;
  readonly fileCount: number;
  readonly failedStep: string | null;
};

type GateStop = {
  readonly exitCode: number;
  readonly failedStep: string | null;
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
  const started = performance.now();
  const outcome = await executePreCommit();
  const record: PreCommitMetric = {
    timestamp: new Date().toISOString(),
    hook: "pre-commit",
    durationMs: Math.round(performance.now() - started),
    fileCount: outcome.fileCount,
    exitCode: outcome.exitCode,
    failedStep: outcome.failedStep,
  };
  await appendMetric(record);
  return outcome.exitCode;
}

async function executePreCommit(): Promise<Outcome> {
  const status = await capture(["git", "status", "--porcelain=v1"]);
  if (status.exitCode !== 0) {
    writeCapture(status);
    return { exitCode: status.exitCode, fileCount: 0, failedStep: "status" };
  }
  const partial = partialStagePaths(status.stdout);
  if (partial.length > 0) {
    process.stderr.write(`${partialStageMessage(partial)}\n`);
    return {
      exitCode: 1,
      fileCount: partial.length,
      failedStep: "partial-stage",
    };
  }
  const selected = await selectStaged();
  if (!selected.ok) {
    return {
      exitCode: selected.code,
      fileCount: 0,
      failedStep: "file-selector",
    };
  }
  if (selected.files.length === 0) {
    return { exitCode: 0, fileCount: 0, failedStep: null };
  }
  const gated = await runFileGates(selected.files, selected.renames);
  return {
    exitCode: gated.exitCode,
    fileCount: selected.files.length,
    failedStep: gated.failedStep,
  };
}

export function partialStagePaths(porcelain: string): readonly string[] {
  const paths: string[] = [];
  for (const raw of porcelain.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    const file = partialPath(line);
    if (file !== null) paths.push(file);
  }
  return paths;
}

export function partialStageMessage(paths: readonly string[]): string {
  const lines = [
    ...paths.map(
      (file) => `pre-commit: ${file} is staged and also has unstaged edits`,
    ),
    "pre-commit: stage the rest of those edits or restore the working tree before committing",
  ];
  return lines.join("\n");
}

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

async function runFileGates(
  files: readonly string[],
  renames: readonly Rename[],
): Promise<GateStop> {
  const sources = sourceTargets(files);
  if (sources.length === 0 && formatTargets(files).length === 0) {
    return { exitCode: 0, failedStep: null };
  }
  const id = `${process.pid}-${crypto.randomUUID()}`;
  const filesPath = path.join(tmpdir(), `deslop-sources-${id}.txt`);
  const renamesPath =
    renames.length === 0
      ? undefined
      : path.join(tmpdir(), `deslop-renames-${id}.txt`);
  if (sources.length > 0) {
    await Bun.write(filesPath, `${sources.join("\n")}\n`);
  }
  if (renamesPath !== undefined) {
    const body = renames
      .map((rename) => `${rename.from}\t${rename.to}`)
      .join("\n");
    await Bun.write(renamesPath, `${body}\n`);
  }
  try {
    return await runCommands(commandsFor(files, filesPath, renamesPath));
  } finally {
    if (sources.length > 0) await Bun.file(filesPath).unlink();
    if (renamesPath !== undefined) await Bun.file(renamesPath).unlink();
  }
}

async function runCommands(
  commands: readonly GateCommand[],
): Promise<GateStop> {
  for (const command of commands) {
    process.stderr.write(`pre-commit: ${command.label}\n`);
    const result = await capture(command.argv);
    if (result.exitCode === 0) continue;
    writeCapture(result);
    return { exitCode: result.exitCode, failedStep: command.label };
  }
  return { exitCode: 0, failedStep: null };
}

export function commandsFor(
  files: readonly string[],
  filesPath: string,
  renamesPath: string | undefined,
): readonly GateCommand[] {
  const commands: GateCommand[] = [];
  const formatted = formatTargets(files);
  if (formatted.length > 0) {
    commands.push({
      label: "fmt",
      argv: ["bun", "fmt", "--no-script", "--check", "--", ...formatted],
    });
  }
  const sources = sourceTargets(files);
  if (sources.length === 0) return commands;
  const renames =
    renamesPath === undefined ? [] : ["--renames-from", renamesPath];
  commands.push(
    {
      label: "oxlint",
      argv: ["oxlint", "--type-aware", ...sources],
    },
    {
      label: "stepdown",
      argv: ["stepdown-rule", "analyze", "--files-from", filesPath, ...renames],
    },
    {
      label: "rule-validator",
      argv: ["rule-validator", "--files-from", filesPath, ...renames],
    },
  );
  return commands;
}

export function formatTargets(files: readonly string[]): readonly string[] {
  return files.filter((file) => hasSuffix(file, FORMAT_SUFFIXES));
}

export function sourceTargets(files: readonly string[]): readonly string[] {
  return files.filter((file) => hasSuffix(file, SOURCE_SUFFIXES));
}

function partialPath(line: string): string | null {
  if (line.length < 4 || line.charAt(2) !== " ") return null;
  const index = line.charAt(0);
  const worktree = line.charAt(1);
  if (!isRecordedChange(index) || !isRecordedChange(worktree)) return null;
  const file = porcelainPath(line.slice(3));
  return file.length === 0 ? null : file;
}

function isRecordedChange(status: string): boolean {
  return status !== " " && status !== "?" && status !== "!";
}

function porcelainPath(rest: string): string {
  const marker = " -> ";
  const at = rest.lastIndexOf(marker);
  const raw = at === -1 ? rest : rest.slice(at + marker.length);
  return unquote(raw.trim());
}

function unquote(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) return value;
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === "string" ? parsed : value;
  } catch {
    return value;
  }
}

function hasSuffix(file: string, suffixes: readonly string[]): boolean {
  return suffixes.some((suffix) => file.endsWith(suffix));
}

function writeCapture(result: Capture): void {
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
}
