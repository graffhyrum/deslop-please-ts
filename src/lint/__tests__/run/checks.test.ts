import { test, expect } from "bun:test";
import { firstNumber, firstString } from "../../checks.ts";
import { CHECKS } from "../../types.ts";

test("first helpers reject an empty list", () => {
  expect(() => firstNumber([])).toThrow("missing number");
  expect(() => firstString([])).toThrow("missing string");
});

test("CHECKS lists all six lints", () => {
  expect(CHECKS).toEqual([
    "module-cycle",
    "tangle",
    "field-leak",
    "shallow-module",
    "wide-directory",
    "long-file",
  ]);
});
