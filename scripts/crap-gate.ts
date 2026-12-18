import { capture, type Capture } from "./capture.ts";

if (import.meta.main) {
  process.exit(await runCrapGate());
}

export async function runCrapGate(): Promise<number> {
  if (!(await Bun.file("coverage/lcov.info").exists())) {
    const coverage = await capture(["bun", "run", "test:coverage"]);
    if (coverage.exitCode !== 0) return fail("coverage", coverage);
  }
  const score = await capture([
    "crap4ts",
    "-c",
    "coverage/lcov.info",
    "-f",
    "lcov",
    "--include",
    "src/**/*.ts",
    "--exclude",
    "{**/*.test.ts,src/packages/todo-app/client.ts}",
    "--quiet",
  ]);
  if (score.exitCode !== 0) return fail("score", score);
  return 0;
}

function fail(label: string, result: Capture): number {
  process.stderr.write(`crap4ts: ${label} failed (exit ${result.exitCode})\n`);
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  return result.exitCode === 0 ? 1 : result.exitCode;
}
