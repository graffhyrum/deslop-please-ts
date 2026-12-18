import { capture, type Capture } from "./capture.ts";

export type Step = {
  readonly label: string;
  readonly argv: readonly string[];
};

export type StepResult = {
  readonly label: string;
  readonly exitCode: number;
};

export type VetReport = {
  readonly results: readonly StepResult[];
};

// Ten gates, in order. Each one runs. None is a stub.
export const steps: readonly Step[] = [
  { label: "fmt", argv: ["bun", "run", "fmt"] },
  { label: "audit", argv: ["bun", "audit"] },
  { label: "typecheck", argv: ["bun", "run", "typecheck"] },
  { label: "lint", argv: ["bun", "run", "lint"] },
  { label: "test", argv: ["bun", "run", "test:coverage"] },
  { label: "stepdown", argv: ["bun", "run", "stepdown"] },
  { label: "rule-validator", argv: ["bun", "run", "rule-validator"] },
  { label: "crap4ts", argv: ["bun", "run", "crap4ts"] },
  { label: "deslop", argv: ["bun", "bin/deslop.ts", "."] },
  { label: "mutate4ts", argv: ["bun", "run", "mutate4ts"] },
];

const FLAGS = ["--all", "--json", "--quiet", "--help"] as const;

export type VetFlags = {
  readonly help: boolean;
  readonly json: boolean;
  readonly quiet: boolean;
  readonly all: boolean;
  readonly unknown: readonly string[];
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
    process.exitCode = 2;
    return;
  }

  const results = await runGate(steps, !args.all, args.quiet);
  if (args.json) console.log(JSON.stringify({ results } satisfies VetReport));
  process.exitCode = results.some((result) => result.exitCode !== 0) ? 1 : 0;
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
    "Run the ten quality gates in order.",
    "",
    "options:",
    "  --quiet   hide step progress",
    "  --json    print one JSON report and hide step progress",
    "  --all     run every gate even after a failure",
    "  --help    show this message",
    "",
    "exit codes: 0 clean, 1 a gate failed, 2 bad input",
  ].join("\n");
}

export async function runGate(
  gateSteps: readonly Step[],
  stopOnFailure = true,
  quiet = false,
): Promise<readonly StepResult[]> {
  const results: StepResult[] = [];
  for (const step of gateSteps) {
    const result = await runStep(step, quiet);
    results.push({ label: step.label, exitCode: result.exitCode });
    if (result.exitCode === 0) continue;
    if (stopOnFailure) break;
  }
  return results;
}

async function runStep(step: Step, quiet: boolean): Promise<Capture> {
  if (quiet) return capture(step.argv);
  return runVisible(step);
}

async function runVisible(step: Step): Promise<Capture> {
  process.stderr.write(`vet: ${step.label} running\n`);
  const proc = Bun.spawn([...step.argv], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const exitCode = (await proc.exited) ?? 1;
  const status = exitCode === 0 ? "ok" : "failed";
  process.stderr.write(`vet: ${step.label} ${status} (exit ${exitCode})\n`);
  return { exitCode, stdout: "", stderr: "" };
}
