import { capture, type Capture } from "../capture.ts";

const PATTERNS = [
  "src/**/*.ts",
  "scripts/**/*.ts",
  "vet/**/*.ts",
  "vet-steps.ts",
  "config.ts",
  "test-file.ts",
] as const;

if (import.meta.main) {
  process.exit(await runStepdown());
}

export async function runStepdown(): Promise<number> {
  const result = await capture(["stepdown-rule", "analyze", ...PATTERNS]);
  if (result.exitCode === 0) return 0;
  return report(result);
}

function report(result: Capture): number {
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  return result.exitCode === 0 ? 1 : result.exitCode;
}
