import { beforeAll, expect, test } from "bun:test";
import { parseVetArgs, runGate, steps, usage, type Step } from "./vet.ts";

test("runs the ten quality gates in order", () => {
  expect(steps.map((step) => step.label)).toEqual([
    "fmt",
    "audit",
    "typecheck",
    "lint",
    "test",
    "stepdown",
    "rule-validator",
    "crap4ts",
    "deslop",
    "mutate4ts",
  ]);
});

test("the self-gate runs this repo's local CLI", () => {
  const deslop = steps.find((step) => step.label === "deslop");
  expect(deslop?.argv).toEqual(["bun", "bin/deslop.ts", "."]);
});

const pass: Step = {
  label: "pass",
  argv: [process.execPath, "-e", "process.exit(0)"],
};

const fail: Step = {
  label: "fail",
  argv: [process.execPath, "-e", "process.exit(1)"],
};

test("stops at the first failing gate by default", async () => {
  const results = await runGate([pass, fail, pass], true, true);

  expect(results).toEqual([
    { label: "pass", exitCode: 0 },
    { label: "fail", exitCode: 1 },
  ]);
});

test("runs every gate when stop-on-failure is disabled", async () => {
  const results = await runGate([pass, fail, pass], false, true);

  expect(results).toEqual([
    { label: "pass", exitCode: 0 },
    { label: "fail", exitCode: 1 },
    { label: "pass", exitCode: 0 },
  ]);
});

function vetProgress(quiet: boolean): string {
  const code = [
    'import { runGate } from "./vet.ts";',
    `const step = { label: "pass", argv: [process.execPath, "-e", "process.exit(0)"] };`,
    `await runGate([step], true, ${quiet});`,
  ].join("\n");
  const result = Bun.spawnSync([process.execPath, "-e", code], {
    cwd: import.meta.dir,
    stdout: "pipe",
    stderr: "pipe",
  });
  return result.stderr.toString();
}

let progress = "";
let quietProgress = "";
let helpCode = -1;
let helpOut = "";
let unknownCode = -1;
let unknownErr = "";

beforeAll(() => {
  progress = vetProgress(false);
  quietProgress = vetProgress(true);
  const help = Bun.spawnSync([process.execPath, "scripts/vet.ts", "--help"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  helpCode = help.exitCode ?? 1;
  helpOut = help.stdout.toString();
  const unknown = Bun.spawnSync(
    [process.execPath, "scripts/vet.ts", "--nope"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  unknownCode = unknown.exitCode ?? 0;
  unknownErr = unknown.stderr.toString();
});

test("reports which step is running unless quiet", () => {
  expect(progress).toContain("vet: pass running\n");
  expect(quietProgress).not.toContain("vet: pass running");
});

test("parseVetArgs accepts quiet, json, all, and help", () => {
  expect(parseVetArgs(["--quiet"])).toEqual({
    help: false,
    json: false,
    quiet: true,
    all: false,
    unknown: [],
  });
  expect(parseVetArgs(["--json"]).quiet).toBe(true);
  expect(parseVetArgs(["--json"]).json).toBe(true);
  expect(parseVetArgs(["--help"]).help).toBe(true);
  expect(parseVetArgs(["--all"]).all).toBe(true);
  expect(parseVetArgs(["--nope"]).unknown).toEqual(["--nope"]);
});

test("usage names the quiet and help flags", () => {
  const text = usage();
  expect(text).toContain("--quiet");
  expect(text).toContain("--help");
  expect(text).toContain("--json");
});

test("--help exits 0 and an unknown flag exits 2", () => {
  expect(helpCode).toBe(0);
  expect(helpOut).toContain("usage: bun run vet");
  expect(unknownCode).toBe(2);
  expect(unknownErr).toContain("unknown option --nope");
});

test("the agent stop hook runs quiet vet", async () => {
  const parsed: unknown = JSON.parse(
    await Bun.file(".cursor/hooks.json").text(),
  );
  expect(parsed).toEqual({
    version: 1,
    hooks: {
      stop: [{ command: "bun run vet --quiet" }],
    },
  });
});
