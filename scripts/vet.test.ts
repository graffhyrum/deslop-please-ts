import { beforeAll, expect, test } from "bun:test";
import { parseVetArgs, usage, VET_ACTIVE_ENV } from "./vet.ts";
import { steps } from "../vet-steps.ts";
import { runGate } from "../vet/gate-runner.ts";
import {
  validateStepGraph,
  type GateStep,
  type StepAction,
} from "../vet/gate-plan.ts";
import { createReporter, type WritableTarget } from "../vet/reporter.ts";

test("runs the nine quality gates", () => {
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
  ]);
});

test("mutation testing is not a vet gate", () => {
  expect(steps.some((step) => step.id === "mutate4ts")).toBe(false);
});

test("mutation testing stays available as an ad-hoc script", async () => {
  const parsed: unknown = JSON.parse(await Bun.file("package.json").text());
  const scripts = (
    parsed as { readonly scripts?: Readonly<Record<string, string>> }
  ).scripts;
  expect(scripts?.mutate4ts).toBe("bun scripts/gate/mutate-gate.ts");
});

test("the self-gate runs this repo's local CLI", () => {
  const deslop = steps.find((step) => step.label === "deslop");
  expect(deslop?.argv).toEqual(["bun", "bin/deslop.ts", "."]);
});

test("formatting prepares serially and coverage feeds crap4ts", () => {
  const fmt = steps.find((step) => step.id === "fmt");
  const crap4ts = steps.find((step) => step.id === "crap4ts");
  expect(fmt?.kind).toBe("prepare");
  expect(crap4ts?.after).toEqual(["test"]);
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

test("usage names the quiet, json, all, and help flags", () => {
  const text = usage();
  expect(text).toContain("--quiet");
  expect(text).toContain("--json");
  expect(text).toContain("--all");
  expect(text).toContain("--help");
});

let helpCode = -1;
let helpOut = "";
let unknownCode = -1;
let unknownErr = "";
let recursiveCode = -1;
let recursiveErr = "";

beforeAll(() => {
  const help = Bun.spawnSync([process.execPath, "scripts/vet.ts", "--help"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  helpCode = help.exitCode ?? -1;
  helpOut = help.stdout.toString();
  const unknown = Bun.spawnSync(
    [process.execPath, "scripts/vet.ts", "--nope"],
    { stdout: "pipe", stderr: "pipe" },
  );
  unknownCode = unknown.exitCode ?? -1;
  unknownErr = unknown.stderr.toString();
  const recursive = Bun.spawnSync(
    [process.execPath, "scripts/vet.ts", "--quiet"],
    {
      env: { ...process.env, [VET_ACTIVE_ENV]: "test" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  recursiveCode = recursive.exitCode ?? -1;
  recursiveErr = recursive.stderr.toString();
});

test("--help exits 0 and an unknown flag exits 2", () => {
  expect(helpCode).toBe(0);
  expect(helpOut).toContain("usage: bun run vet");
  expect(unknownCode).toBe(2);
  expect(unknownErr).toContain("unknown option --nope");
});

test("a recursive invocation exits 2 before a check runs", () => {
  expect(recursiveCode).toBe(2);
  expect(recursiveErr).toContain('recursive invocation inside "test"');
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

const passed: StepAction = async () => ({ kind: "passed" });
const failed: StepAction = async () => ({
  kind: "failed",
  exitCode: 1,
  stdout: "",
  stderr: "boom\n",
});

function concurrent(
  id: string,
  run: StepAction = passed,
  after: readonly string[] = [],
): GateStep {
  return { id, label: id, kind: "concurrent", after, run };
}

function prepare(id: string, run: StepAction = passed): GateStep {
  return { id, label: id, kind: "prepare", run };
}

test("validateStepGraph accepts a valid prepare/concurrent plan", () => {
  expect(
    validateStepGraph([
      prepare("fmt"),
      concurrent("test"),
      concurrent("crap", passed, ["test"]),
    ]),
  ).toEqual({ ok: true });
});

test("validateStepGraph rejects duplicate and empty ids", () => {
  expect(validateStepGraph([concurrent("a"), concurrent("a")])).toEqual({
    ok: false,
    error: 'duplicate step id "a"',
  });
  expect(validateStepGraph([concurrent("")])).toEqual({
    ok: false,
    error: "step id must not be empty",
  });
});

test("validateStepGraph rejects self, unknown, non-concurrent, and cyclic dependencies", () => {
  expect(validateStepGraph([concurrent("a", passed, ["a"])])).toEqual({
    ok: false,
    error: 'step "a" cannot depend on itself',
  });
  expect(validateStepGraph([concurrent("a", passed, ["missing"])])).toEqual({
    ok: false,
    error:
      'concurrent step "a" depends on unknown or non-concurrent step "missing"',
  });
  expect(
    validateStepGraph([prepare("fmt"), concurrent("a", passed, ["fmt"])]),
  ).toEqual({
    ok: false,
    error:
      'concurrent step "a" depends on unknown or non-concurrent step "fmt"',
  });
  expect(
    validateStepGraph([
      concurrent("a", passed, ["b"]),
      concurrent("b", passed, ["a"]),
    ]),
  ).toEqual({ ok: false, error: "cycle detected in step dependencies" });
});

test("an invalid plan reports exit 2 without starting a step", async () => {
  let started = false;
  const outcome = await runGate([
    concurrent("a", async () => {
      started = true;
      return { kind: "passed" };
    }),
    concurrent("b", passed, ["missing"]),
  ]);
  expect(started).toBe(false);
  expect(outcome.ok).toBe(false);
  expect(outcome.ok ? "ok" : outcome.reason).toBe("invalid-plan");
  expect(outcome.exitCode).toBe(2);
});

test("independent concurrent checks start together", async () => {
  const order: string[] = [];
  const slow: StepAction = async () => {
    order.push("slow-start");
    await Bun.sleep(25);
    order.push("slow-end");
    return { kind: "passed" };
  };
  const fast: StepAction = async () => {
    order.push("fast-start");
    return { kind: "passed" };
  };
  await runGate([concurrent("slow", slow), concurrent("fast", fast)]);
  expect(order.indexOf("fast-start")).toBeLessThan(order.indexOf("slow-end"));
});

test("a dependent check waits for its after ids", async () => {
  const order: string[] = [];
  const slow: StepAction = async () => {
    await Bun.sleep(25);
    order.push("source-end");
    return { kind: "passed" };
  };
  const tail: StepAction = async () => {
    order.push("tail");
    return { kind: "passed" };
  };
  await runGate([
    concurrent("source", slow),
    concurrent("tail", tail, ["source"]),
  ]);
  expect(order).toEqual(["source-end", "tail"]);
});

test("prepare runs before concurrent checks", async () => {
  const order: string[] = [];
  const mark =
    (name: string): StepAction =>
    async () => {
      order.push(name);
      return { kind: "passed" };
    };
  await runGate([
    concurrent("check", mark("check")),
    prepare("fmt", mark("fmt")),
  ]);
  expect(order).toEqual(["fmt", "check"]);
});

test("a failing check cancels in-flight work and skips dependents", async () => {
  const cancelled: StepAction = (signal) =>
    new Promise((resolve) => {
      signal.addEventListener("abort", () => {
        resolve({ kind: "cancelled", stdout: "", stderr: "" });
      });
    });
  let tailStarted = false;
  const outcome = await runGate([
    concurrent("fail", failed),
    concurrent("in-flight", cancelled),
    concurrent(
      "tail",
      async () => {
        tailStarted = true;
        return { kind: "passed" };
      },
      ["fail"],
    ),
  ]);
  expect(tailStarted).toBe(false);
  expect(outcome.ok).toBe(false);
  expect(outcome.ok ? "ok" : outcome.reason).toBe("step-failed");
  expect(outcome.steps.find((step) => step.id === "in-flight")?.status).toBe(
    "cancelled",
  );
  expect(outcome.steps.find((step) => step.id === "tail")?.status).toBe(
    "skipped",
  );
});

test("--all continues independent checks but still skips dependents of failures", async () => {
  const ran: string[] = [];
  const mark =
    (name: string): StepAction =>
    async () => {
      ran.push(name);
      return { kind: "passed" };
    };
  const outcome = await runGate(
    [
      concurrent("fail", failed),
      concurrent("independent", mark("independent")),
      concurrent("blocked", mark("blocked"), ["fail"]),
    ],
    { continueOnFailure: true },
  );
  expect(ran).toEqual(["independent"]);
  expect(outcome.steps.find((step) => step.id === "independent")?.status).toBe(
    "passed",
  );
  expect(outcome.steps.find((step) => step.id === "blocked")?.status).toBe(
    "skipped",
  );
});

test("an already-aborted signal produces an aborted outcome", async () => {
  const controller = new AbortController();
  controller.abort();
  const outcome = await runGate([concurrent("a")], {
    signal: controller.signal,
  });
  expect(outcome.ok).toBe(false);
  expect(outcome.ok ? "ok" : outcome.reason).toBe("aborted");
});

function fakeStream(): WritableTarget & {
  readonly text: string;
  write: (s: string) => unknown;
} {
  const stream = {
    text: "",
    write(chunk: string) {
      stream.text += chunk;
    },
  };
  return stream;
}

test("stream mode reports each transition and a summary without ANSI", async () => {
  const stream = fakeStream();
  const reporter = createReporter({ mode: "stream", stream, env: {} });
  await runGate([prepare("fmt"), concurrent("check")], {
    onEvent: reporter.onEvent,
  });
  reporter.dispose();
  expect(stream.text).toContain("vet: running 2 checks\n");
  expect(stream.text).toContain("▸ fmt...\n");
  expect(stream.text).toContain("✓ fmt (");
  expect(stream.text).toContain("✓ check (");
  expect(stream.text).toContain("checks passed (");
  expect(stream.text).not.toContain("\x1b[");
});

test("quiet mode is silent on success", async () => {
  const stream = fakeStream();
  const reporter = createReporter({ mode: "quiet", stream, env: {} });
  await runGate([concurrent("check")], { onEvent: reporter.onEvent });
  reporter.dispose();
  expect(stream.text).toBe("");
});

test("stream mode bounds failure output with an omission marker", async () => {
  const stream = fakeStream();
  const noisy: StepAction = async () => ({
    kind: "failed",
    exitCode: 7,
    stdout: "",
    stderr: `${Array.from({ length: 20 }, (_, i) => `line ${i}`).join("\n")}\n`,
  });
  const reporter = createReporter({ mode: "stream", stream, env: {} });
  const outcome = await runGate([concurrent("fail", noisy)], {
    onEvent: reporter.onEvent,
  });
  reporter.dispose();
  expect(outcome.ok).toBe(false);
  expect(stream.text).toContain('vet: step "fail" failed (exit 7)');
  expect(stream.text).toContain("lines omitted");
  expect(stream.text).not.toContain("line 9\n");
});

test("TTY mode renders a colored frame with glyphs and elapsed time", async () => {
  const stream = {
    text: "",
    isTTY: true,
    columns: 80,
    rows: 20,
    write(chunk: string) {
      stream.text += chunk;
    },
  };
  const reporter = createReporter({
    mode: "auto",
    stream,
    env: {},
    nowNs: () => 0,
    tickIntervalMs: 10_000,
  });
  await runGate([concurrent("check")], {
    onEvent: reporter.onEvent,
    nowNs: () => 0,
  });
  reporter.dispose();
  expect(stream.text).toContain("\x1b[?25l");
  expect(stream.text).toContain("\x1b[32m");
  expect(stream.text).toContain("✓ check");
  expect(stream.text).toContain("1/1 checks passed (0ms)");
  expect(stream.text).toContain("\x1b[?25h");
});
