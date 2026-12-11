import { expect, test } from "bun:test";
import {
  commandsFor,
  crapTargets,
  formatTargets,
  mutateTargets,
  sourceTargets,
} from "./pre-commit.ts";

test("file gates receive staged paths through --files-from", () => {
  const commands = commandsFor("/tmp/files.txt", "/tmp/renames.txt");
  expect(commands.map((command) => command.label)).toEqual([
    "rule-validator",
    "stepdown",
  ]);
  for (const command of commands) {
    expect(command.argv).toContain("--files-from");
    expect(command.argv).toContain("/tmp/files.txt");
    expect(command.argv).toContain("--renames-from");
  }
});

test("a gate list without renames omits --renames-from", () => {
  const commands = commandsFor("/tmp/files.txt", undefined);
  for (const command of commands) {
    expect(command.argv).not.toContain("--renames-from");
  }
});

test("stepdown stays in analyze mode", () => {
  const stepdown = commandsFor("/tmp/files.txt", undefined).find(
    (command) => command.label === "stepdown",
  );
  expect(stepdown?.argv[0]).toBe("stepdown-rule");
  expect(stepdown?.argv[1]).toBe("analyze");
});

test("format and source filters keep the files those tools read", () => {
  const files = ["src/cli.ts", "README.md", "notes.txt", "src/cli.test.ts"];
  expect(formatTargets(files)).toEqual([
    "src/cli.ts",
    "README.md",
    "src/cli.test.ts",
  ]);
  expect(sourceTargets(files)).toEqual(["src/cli.ts", "src/cli.test.ts"]);
});

test("crap and mutation targets stay on scored product source", () => {
  const files = [
    "src/cli.ts",
    "src/cli.test.ts",
    "src/packages/todo-app/client.ts",
    "src/packages/todo-app/lib/store.ts",
    "scripts/vet.ts",
    "config.ts",
  ];
  expect(crapTargets(files)).toEqual([
    "src/cli.ts",
    "src/packages/todo-app/lib/store.ts",
  ]);
  expect(mutateTargets(files)).toEqual(["src/cli.ts", "config.ts"]);
});
