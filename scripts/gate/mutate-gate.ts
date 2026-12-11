import { capture, type Capture } from "../capture.ts";

type Group = {
  readonly label: string;
  readonly files: readonly string[];
  readonly testCommand: string;
};

// Product source. The sample app under src/packages is not in this list.
const GROUPS: readonly Group[] = [
  {
    label: "cli",
    files: ["src/cli.ts"],
    testCommand: "bun test --bail src/cli.test.ts",
  },
  {
    label: "lint",
    files: [
      "src/lint/checks.ts",
      "src/lint/graph.ts",
      "src/lint/run.ts",
      "src/lint/types.ts",
    ],
    testCommand: "bun test --bail src/lint.test.ts",
  },
  {
    label: "model",
    files: [
      "src/model/build.ts",
      "src/model/collect.ts",
      "src/model/copies.ts",
      "src/model/types.ts",
    ],
    testCommand: "bun test --bail src/model.test.ts",
  },
  {
    label: "config",
    files: ["config.ts"],
    testCommand: "bun test --bail config.test.ts",
  },
  {
    label: "test-file",
    files: ["test-file.ts"],
    testCommand: "bun test --bail test-file.test.ts",
  },
];

export const PRODUCT_FILES: readonly string[] = GROUPS.flatMap(
  (group) => group.files,
);

export function groupsFor(files: readonly string[]): readonly Group[] {
  const selected = new Set(files);
  return GROUPS.map((group) => ({
    label: group.label,
    testCommand: group.testCommand,
    files: group.files.filter((file) => selected.has(file)),
  })).filter((group) => group.files.length > 0);
}

if (import.meta.main) {
  process.exit(await runMutate());
}

export async function runMutate(): Promise<number> {
  for (const group of GROUPS) {
    const code = await mutateGroup(group);
    if (code !== 0) return code;
  }
  return 0;
}

async function mutateGroup(group: Group): Promise<number> {
  process.stderr.write(
    `mutate4ts: ${group.label} (${group.files.length} files)\n`,
  );
  const result = await capture(argvFor(group));
  if (result.exitCode === 0) return 0;
  return report(group.label, result);
}

function argvFor(group: Group): readonly string[] {
  return [
    "mutate4ts",
    "--test-command",
    group.testCommand,
    ...group.files.flatMap((file) => ["--files", file]),
  ];
}

function report(label: string, result: Capture): number {
  process.stderr.write(
    `mutate4ts: ${label} failed (exit ${result.exitCode})\n`,
  );
  if (result.stdout.length > 0) process.stdout.write(result.stdout);
  if (result.stderr.length > 0) process.stderr.write(result.stderr);
  return result.exitCode === 0 ? 1 : result.exitCode;
}
