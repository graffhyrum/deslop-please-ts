import type { Model } from "../model/types.ts";
import {
  fieldLeak,
  longFile,
  moduleCycle,
  shallowModule,
  tangle,
  wideDirectory,
} from "./checks.ts";
import type { Diagnostic, LintOptions } from "./types.ts";

export function runLints(
  model: Model,
  options: LintOptions,
): readonly Diagnostic[] {
  const found: Diagnostic[] = [
    ...moduleCycle(model, options),
    ...tangle(model, options),
    ...fieldLeak(model, options),
    ...shallowModule(model, options),
    ...wideDirectory(model, options),
    ...longFile(model, options),
  ];
  return found.sort(compareDiagnostics);
}

export function formatDiagnostics(diagnostics: readonly Diagnostic[]): string {
  const lines: string[] = [];
  for (const d of diagnostics) {
    lines.push(`error[${d.code}]: ${d.message}`);
    lines.push(`  --> ${d.file}:${d.line}:${d.column}`);
    for (const note of d.notes) lines.push(`  = note: ${note}`);
    lines.push("");
  }
  return lines.join("\n");
}

function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
  const byFile = a.file.localeCompare(b.file);
  if (byFile !== 0) return byFile;
  const byLine = a.line - b.line;
  if (byLine !== 0) return byLine;
  return a.code.localeCompare(b.code);
}
