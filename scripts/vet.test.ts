import { beforeAll, expect, test } from "bun:test";
import { runGate, steps, type Step } from "./vet.ts";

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

beforeAll(() => {
  progress = vetProgress(false);
  quietProgress = vetProgress(true);
});

test("reports which step is running unless quiet", () => {
  expect(progress).toContain("vet: pass running\n");
  expect(quietProgress).not.toContain("vet: pass running");
});
