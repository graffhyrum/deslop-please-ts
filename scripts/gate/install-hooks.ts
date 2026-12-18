import path from "node:path";
import { capture } from "../capture.ts";

const HOOKS_PATH = ".githooks";

if (import.meta.main) {
  process.exit(await installHooks());
}

export async function installHooks(): Promise<number> {
  if (!(await cwdIsRepoRoot())) return 0;
  const config = await capture(["git", "config", "core.hooksPath", HOOKS_PATH]);
  if (config.exitCode !== 0) {
    if (config.stdout.length > 0) process.stdout.write(config.stdout);
    if (config.stderr.length > 0) process.stderr.write(config.stderr);
  }
  return config.exitCode;
}

async function cwdIsRepoRoot(): Promise<boolean> {
  const probe = await capture(["git", "rev-parse", "--show-toplevel"]);
  if (probe.exitCode !== 0) return false;
  return path.resolve(probe.stdout.trim()) === path.resolve(process.cwd());
}
