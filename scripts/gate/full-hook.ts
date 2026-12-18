import { capture, type Capture } from "../capture.ts";
import { appendMetric, type FullHookMetric } from "./metrics.ts";

const FULL_HOOKS = ["pre-push", "pre-merge-commit"] as const;

export type FullHookName = (typeof FULL_HOOKS)[number];

if (import.meta.main) {
  const name = process.argv[2];
  if (!isFullHook(name)) {
    process.stderr.write("full-hook: expected pre-push or pre-merge-commit\n");
    process.exit(2);
  }
  process.exit(await runFullHook(name));
}

export function isFullHook(value: string | undefined): value is FullHookName {
  return value === "pre-push" || value === "pre-merge-commit";
}

export async function runFullHook(hook: FullHookName): Promise<number> {
  const started = performance.now();
  const result = await capture(["bun", "run", "vet"]);
  if (result.exitCode !== 0) writeCapture(result);
  await appendMetric(fullHookMetric(hook, elapsed(started), result.exitCode));
  return result.exitCode;
}

export function fullHookMetric(
  hook: FullHookName,
  durationMs: number,
  exitCode: number,
): FullHookMetric {
  return {
    timestamp: new Date().toISOString(),
    hook,
    durationMs,
    exitCode,
  };
}

function elapsed(started: number): number {
  return Math.round(performance.now() - started);
}

function writeCapture(result: Capture): void {
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
}
