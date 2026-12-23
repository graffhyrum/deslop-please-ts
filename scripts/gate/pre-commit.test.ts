import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { capture } from "../capture.ts";
import { fullHookMetric, isFullHook } from "./full-hook.ts";
import { appendMetric, type PreCommitMetric } from "./metrics.ts";
import {
  commandsFor,
  formatTargets,
  partialStageMessage,
  partialStagePaths,
  sourceTargets,
} from "./pre-commit.ts";

const root = path.resolve(import.meta.dir, "../..");
const bins = path.resolve(root, "node_modules/.bin");
const dirs: string[] = [];

type HookRun = {
  readonly exitCode: number;
  readonly stderr: string;
  readonly metrics: string;
};

let clean: HookRun = { exitCode: -1, stderr: "", metrics: "" };
let partial: HookRun = { exitCode: -1, stderr: "", metrics: "" };
let absentGit = -1;
let installedHooks = "";
let parentBefore = "";
let parentAfter = "";

beforeAll(async () => {
  parentBefore = hooksPath(root);
  clean = await runCommit(false);
  partial = await runCommit(true);
  absentGit = await installIn(await emptyDir("deslop-nogit-"));
  const repo = await emptyDir("deslop-git-");
  await exec(["git", "init"], repo);
  const code = await installIn(repo);
  if (code !== 0) throw new Error(`install exited ${code}`);
  installedHooks = hooksPath(repo);
  const nested = await mkdtemp(path.join(root, ".tmp-hooks-XXXXXX"));
  await installIn(nested);
  parentAfter = hooksPath(root);
});

afterAll(async () => {
  for (const dir of dirs) await rm(dir, { recursive: true, force: true });
});

test("staged checks are fmt, oxlint, and stepdown", () => {
  const commands = commandsFor(
    ["src/cli.ts", "README.md"],
    "/tmp/files.txt",
    "/tmp/renames.txt",
  );
  expect(commands.map((command) => command.label)).toEqual([
    "fmt",
    "oxlint",
    "stepdown",
  ]);
  expect(commands[0]?.argv).toEqual([
    "bun",
    "fmt",
    "--no-script",
    "--check",
    "--",
    "src/cli.ts",
    "README.md",
  ]);
  expect(commands[1]?.argv).toEqual([
    "bun",
    "lint",
    "--no-script",
    "--type-aware",
    "src/cli.ts",
  ]);
  for (const command of commands.slice(2)) {
    expect(command.argv).toContain("--files-from");
    expect(command.argv).toContain("/tmp/files.txt");
    expect(command.argv).toContain("--renames-from");
  }
});

test("a gate list without renames omits --renames-from", () => {
  const commands = commandsFor(["src/cli.ts"], "/tmp/files.txt", undefined);
  for (const command of commands) {
    expect(command.argv).not.toContain("--renames-from");
  }
});

test("stepdown stays in analyze mode", () => {
  const stepdown = commandsFor(
    ["src/cli.ts"],
    "/tmp/files.txt",
    undefined,
  ).find((command) => command.label === "stepdown");
  expect(stepdown?.argv[0]).toBe("stepdown-rule");
  expect(stepdown?.argv[1]).toBe("analyze");
});

test("markdown skips the source gates and other files skip every gate", () => {
  expect(
    commandsFor(["README.md"], "/tmp/files.txt", undefined).map(
      (command) => command.label,
    ),
  ).toEqual(["fmt"]);
  expect(commandsFor(["LICENSE"], "/tmp/files.txt", undefined)).toEqual([]);
});

test("format and source filters keep the files those tools read", () => {
  const files = ["src/cli.ts", "README.md", "notes.txt", "src/cli.test.ts"];
  expect(formatTargets(files)).toEqual([
    "src/cli.ts",
    "README.md",
    "src/cli.test.ts",
  ]);
  expect(sourceTargets(files)).toEqual(["src/cli.ts", "src/cli.test.ts"]);
});

test("partial stage paths are staged files that also have worktree edits", () => {
  const porcelain = [
    'AM "my file.ts"',
    "AM renamed.ts",
    " M unstaged.ts",
    "M  staged.ts",
    "?? fresh.ts",
    "R  old.ts -> kept.ts",
    "RM old.ts -> dirty.ts",
    "",
  ].join("\n");
  expect(partialStagePaths(porcelain)).toEqual([
    "my file.ts",
    "renamed.ts",
    "dirty.ts",
  ]);
});

test("the partial-stage message names the file and the way out", () => {
  const message = partialStageMessage(["src/cli.ts"]);
  expect(message).toContain("src/cli.ts is staged and also has unstaged edits");
  expect(message).toContain("stage the rest of those edits");
});

test("an empty stage exits 0 and records a clean pre-commit metric", () => {
  expect(clean.exitCode).toBe(0);
  const line = metric(clean.metrics);
  expect(line.hook).toBe("pre-commit");
  expect(line.fileCount).toBe(0);
  expect(line.exitCode).toBe(0);
  expect(line.failedStep).toBeNull();
  expect(line.durationMs).toBeGreaterThanOrEqual(0);
  expect(line.timestamp).toContain("T");
});

test("a partial stage fails before the file gates", () => {
  expect(partial.exitCode).toBe(1);
  expect(partial.stderr).toContain(
    "file.ts is staged and also has unstaged edits",
  );
  expect(partial.stderr).toContain("stage the rest of those edits");
  const line = metric(partial.metrics);
  expect(line.failedStep).toBe("partial-stage");
  expect(line.fileCount).toBe(1);
  expect(line.exitCode).toBe(1);
});

test("appendMetric keeps earlier JSONL lines", async () => {
  const dir = await emptyDir("deslop-metrics-");
  const metricsPath = path.join(dir, ".vet-metrics.jsonl");
  const first: PreCommitMetric = {
    timestamp: "2026-12-11T00:00:00.000Z",
    hook: "pre-commit",
    durationMs: 3,
    fileCount: 1,
    exitCode: 0,
    failedStep: null,
  };
  await appendMetric(first, metricsPath);
  await appendMetric(fullHookMetric("pre-push", 9, 0), metricsPath);
  const lines = (await Bun.file(metricsPath).text()).trim().split("\n");
  const firstLine = lines[0];
  const secondLine = lines[1];
  expect(lines).toHaveLength(2);
  expect(JSON.parse(firstLine ?? "")).toEqual(first);
  expect(JSON.parse(secondLine ?? "")).toMatchObject({
    hook: "pre-push",
    durationMs: 9,
    exitCode: 0,
  });
  expect(JSON.parse(secondLine ?? "")).not.toHaveProperty("fileCount");
});

test("full hook names are pre-push and pre-merge-commit", () => {
  expect(isFullHook("pre-push")).toBe(true);
  expect(isFullHook("pre-merge-commit")).toBe(true);
  expect(isFullHook("pre-commit")).toBe(false);
  expect(isFullHook(undefined)).toBe(false);
  const record = fullHookMetric("pre-merge-commit", 40, 1);
  expect(record).toMatchObject({
    hook: "pre-merge-commit",
    durationMs: 40,
    exitCode: 1,
  });
  expect(record.timestamp).toContain("T");
});

test("install skips a directory with no .git", () => {
  expect(absentGit).toBe(0);
});

test("install sets core.hooksPath when this directory is the git root", () => {
  expect(installedHooks).toBe(".githooks");
});

test("install does not retarget a parent repository", () => {
  expect(parentBefore).toBe(".githooks");
  expect(parentAfter).toBe(parentBefore);
});

test("git hooks delegate to the bun gate scripts", async () => {
  const preCommit = await Bun.file(
    path.join(root, ".githooks/pre-commit"),
  ).text();
  const prePush = await Bun.file(path.join(root, ".githooks/pre-push")).text();
  const preMerge = await Bun.file(
    path.join(root, ".githooks/pre-merge-commit"),
  ).text();
  expect(preCommit).toContain("runPreCommit");
  expect(prePush).toContain('runFullHook("pre-push")');
  expect(preMerge).toContain('runFullHook("pre-merge-commit")');
});

test("local gate state stays untracked", async () => {
  const ignore = await Bun.file(path.join(root, ".gitignore")).text();
  expect(ignore).toContain(".vet-metrics.jsonl");
  expect(ignore).toContain("!.cursor/hooks.json");
});

async function runCommit(dirty: boolean): Promise<HookRun> {
  const dir = await emptyDir("deslop-commit-");
  await exec(["git", "init"], dir);
  await Bun.write(path.join(dir, "file.ts"), "export const value = 1;\n");
  if (!dirty) {
    await Bun.write(
      path.join(dir, "untracked.ts"),
      "export const extra = 1;\n",
    );
    return runHook(dir);
  }
  await exec(["git", "add", "--", "file.ts"], dir);
  await Bun.write(path.join(dir, "file.ts"), "export const value = 2;\n");
  return runHook(dir);
}

test("capture resolves a local bin without it on the inherited PATH", async () => {
  const inherited = (process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => path.resolve(entry) !== bins)
    .join(path.delimiter);
  const result = await capture(["file-selector", "--help"], {
    env: { PATH: inherited },
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain("Usage: file-selector");
});

async function emptyDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), `${prefix}XXXXXX`));
  dirs.push(dir);
  return dir;
}

async function runHook(cwd: string): Promise<HookRun> {
  const result = Bun.spawnSync(
    [process.execPath, path.resolve(import.meta.dir, "pre-commit.ts")],
    { cwd, env: hookEnv(), stdout: "pipe", stderr: "pipe" },
  );
  return {
    exitCode: result.exitCode ?? 1,
    stderr: result.stderr.toString(),
    metrics: await Bun.file(path.join(cwd, ".vet-metrics.jsonl")).text(),
  };
}

async function installIn(dir: string): Promise<number> {
  dirs.push(dir);
  const result = Bun.spawnSync(
    [process.execPath, path.resolve(import.meta.dir, "install-hooks.ts")],
    { cwd: dir, env: hookEnv(), stdout: "pipe", stderr: "pipe" },
  );
  return result.exitCode ?? 1;
}

async function exec(argv: readonly string[], cwd: string): Promise<void> {
  const result = Bun.spawnSync([...argv], {
    cwd,
    env: hookEnv(),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode === 0) return;
  throw new Error(
    `${argv.join(" ")} exited ${result.exitCode}: ${result.stderr.toString()}`,
  );
}

function hooksPath(cwd: string): string {
  const result = Bun.spawnSync(["git", "config", "--get", "core.hooksPath"], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return result.stdout.toString().trim();
}

function hookEnv(): Record<string, string | undefined> {
  return {
    ...process.env,
    PATH: `${bins}${path.delimiter}${process.env.PATH ?? ""}`,
  };
}

function metric(text: string): PreCommitMetric {
  const line = text.trim().split("\n").at(-1);
  if (line === undefined) throw new Error("missing metrics");
  const parsed: unknown = JSON.parse(line);
  if (!isPreCommitMetric(parsed))
    throw new Error("metrics line has the wrong shape");
  return parsed;
}

function isPreCommitMetric(value: unknown): value is PreCommitMetric {
  if (value === null || typeof value !== "object") return false;
  if (!("hook" in value) || value.hook !== "pre-commit") return false;
  if (!("fileCount" in value) || typeof value.fileCount !== "number")
    return false;
  if (!("exitCode" in value) || typeof value.exitCode !== "number")
    return false;
  if (!("durationMs" in value) || typeof value.durationMs !== "number") {
    return false;
  }
  if (!("timestamp" in value) || typeof value.timestamp !== "string")
    return false;
  if (!("failedStep" in value)) return false;
  return value.failedStep === null || typeof value.failedStep === "string";
}
