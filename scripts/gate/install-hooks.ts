const HOOKS_PATH = ".githooks";

if (import.meta.main) {
  process.exit(await installHooks());
}

export async function installHooks(): Promise<number> {
  if (!(await insideWorkTree())) return 0;
  const config = Bun.spawn(["git", "config", "core.hooksPath", HOOKS_PATH], {
    stdout: "inherit",
    stderr: "inherit",
  });
  return (await config.exited) ?? 1;
}

async function insideWorkTree(): Promise<boolean> {
  const probe = Bun.spawn(["git", "rev-parse", "--is-inside-work-tree"], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const code = await probe.exited;
  return code === 0;
}
