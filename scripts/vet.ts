import { runCommandStep } from "./capture.ts";
import { steps, type VetStep } from "../vet-steps.ts";
import {
  EXIT_CODES,
  signalExitCode,
  type InterruptSignal,
} from "../vet/exit-status.ts";
import { runGate } from "../vet/gate-runner.ts";
import type { GateStep, GateOutcome } from "../vet/gate-plan.ts";
import { createReporter } from "../vet/reporter.ts";

export const VET_ACTIVE_ENV = "VET_ACTIVE_STEP";

const FLAGS = ["--all", "--json", "--quiet", "--help"] as const;
const BUILTIN_SUBCOMMANDS = new Set([
  "audit",
  "build",
  "check",
  "fmt",
  "run",
  "test",
  "x",
]);

export type VetFlags = {
  readonly help: boolean;
  readonly json: boolean;
  readonly quiet: boolean;
  readonly all: boolean;
  readonly unknown: readonly string[];
};

export type StepResult = {
  readonly label: string;
  readonly exitCode: number;
};

export type VetReport = {
  readonly results: readonly StepResult[];
};

if (import.meta.main) {
  await main();
}

async function main(): Promise<void> {
  const args = parseVetArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (args.unknown.length > 0) {
    process.stderr.write(`vet: unknown option ${args.unknown.join(", ")}\n`);
    process.exitCode = EXIT_CODES.invalidPlan;
    return;
  }
  const active = process.env[VET_ACTIVE_ENV];
  if (active !== undefined) {
    process.stderr.write(
      `vet: recursive invocation inside "${active}" (args: ${process.argv.slice(2).join(" ") || "(none)"}). Check package.json scripts shadowing a bun or bunx subcommand.\n`,
    );
    process.exitCode = EXIT_CODES.invalidPlan;
    return;
  }
  const blocked = await preflightBlock(steps);
  if (blocked !== null) {
    process.stderr.write(`${blocked}\n`);
    process.exitCode = 1;
    return;
  }

  const reporter = createReporter({
    mode: args.quiet ? "quiet" : "auto",
    completeFailureOutputStepIds: steps
      .filter((step) => step.failureOutput === "complete")
      .map((step) => step.id),
  });
  const controller = new AbortController();
  const guard = attachOsSignals(controller);
  try {
    const outcome = await runGate(toGateSteps(steps), {
      signal: controller.signal,
      onEvent: reporter.onEvent,
      continueOnFailure: args.all,
    });
    if (!outcome.ok) reportFailures(outcome, steps);
    if (args.json)
      process.stdout.write(`${JSON.stringify(toReport(outcome))}\n`);
    process.exitCode = guard.terminationCode() ?? outcome.exitCode;
  } finally {
    guard.detach();
    reporter.dispose();
  }
}

export function parseVetArgs(args: readonly string[]): VetFlags {
  const known = new Set<string>(FLAGS);
  return {
    help: args.includes("--help"),
    json: args.includes("--json"),
    quiet: args.includes("--quiet") || args.includes("--json"),
    all: args.includes("--all"),
    unknown: args.filter((arg) => !known.has(arg)),
  };
}

export function usage(): string {
  return [
    "usage: bun run vet [--quiet] [--json] [--all] [--help]",
    "",
    "Run the nine quality gates, with independent checks in parallel.",
    "",
    "options:",
    "  --quiet   hide step progress",
    "  --json    print one JSON report and hide step progress",
    "  --all     run every gate even after a failure",
    "  --help    show this message",
    "",
    "exit codes: 0 clean, 1 a gate failed, 2 bad input, 130 interrupted",
  ].join("\n");
}

function toGateSteps(registry: readonly VetStep[]): GateStep[] {
  return registry.map((step) => {
    const common = {
      id: step.id,
      label: step.label,
      run: (signal: AbortSignal) =>
        runCommandStep(step.argv, {
          signal,
          env: { [VET_ACTIVE_ENV]: step.id },
          ...(step.kind === "prepare"
            ? { interruptSignal: "SIGINT" as const, killTimeoutMs: null }
            : {}),
        }),
    };
    if (step.kind === "prepare") return { kind: "prepare", ...common };
    return { kind: "concurrent", after: step.after ?? [], ...common };
  });
}

function toReport(outcome: GateOutcome): VetReport {
  const failures = "failures" in outcome ? outcome.failures : [];
  const exitCodes = new Map(
    failures.map((failure) => [failure.id, failure.exitCode]),
  );
  return {
    results: outcome.steps.map((step) => ({
      label: step.label,
      exitCode: step.status === "failed" ? (exitCodes.get(step.id) ?? 1) : 0,
    })),
  };
}

function reportFailures(
  outcome: GateOutcome,
  registry: readonly VetStep[],
): void {
  if (!("failures" in outcome)) return;
  for (const failure of outcome.failures) {
    const step = registry.find((candidate) => candidate.id === failure.id);
    if (step === undefined) continue;
    const detail =
      failure.spawnError === undefined
        ? `exit ${failure.exitCode}`
        : "could not start";
    process.stderr.write(`vet: FAILED at ${step.label} (${detail})\n`);
    if (failure.spawnError !== undefined)
      process.stderr.write(`  error: ${failure.spawnError}\n`);
    process.stderr.write(`  rule: ${step.rule}\n`);
    process.stderr.write(`  command: ${step.argv.join(" ")}\n`);
    process.stderr.write("  files: selected by this check\n");
    process.stderr.write(`  fix: ${step.fix}\n`);
    process.stderr.write(`  rerun: ${step.argv.join(" ")}\n`);
  }
}

function attachOsSignals(controller: AbortController): {
  readonly detach: () => void;
  readonly terminationCode: () => number | undefined;
} {
  let code: number | undefined;
  const onSignal = (signal: InterruptSignal) => () => {
    if (code !== undefined) return;
    code = signalExitCode(signal);
    controller.abort();
  };
  const onSigint = onSignal("SIGINT");
  const onSigterm = onSignal("SIGTERM");
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);
  return {
    detach: () => {
      process.off("SIGINT", onSigint);
      process.off("SIGTERM", onSigterm);
    },
    terminationCode: () => code,
  };
}

async function preflightBlock(
  registry: readonly VetStep[],
): Promise<string | null> {
  const scripts = await packageScripts();
  const lines: string[] = [];
  for (const step of registry) {
    const [bin, sub] = step.argv;
    if (bin !== "bun" || sub === undefined || sub === "run") continue;
    if (!BUILTIN_SUBCOMMANDS.has(sub) || !scripts.has(sub)) continue;
    lines.push(
      `vet: bun ${sub} resolves to package.json's "${sub}" script, not the built-in. Rename the script or call bun --no-script ${sub}.`,
    );
  }
  return lines.length === 0 ? null : lines.join("\n");
}

async function packageScripts(): Promise<ReadonlySet<string>> {
  const parsed: unknown = JSON.parse(await Bun.file("package.json").text());
  if (typeof parsed !== "object" || parsed === null) return new Set();
  const scripts = (parsed as { readonly scripts?: unknown }).scripts;
  if (typeof scripts !== "object" || scripts === null) return new Set();
  return new Set(Object.keys(scripts));
}
