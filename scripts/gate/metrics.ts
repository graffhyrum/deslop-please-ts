export type PreCommitMetric = {
  readonly timestamp: string;
  readonly hook: "pre-commit";
  readonly durationMs: number;
  readonly fileCount: number;
  readonly exitCode: number;
  readonly failedStep: string | null;
};

export type FullHookMetric = {
  readonly timestamp: string;
  readonly hook: "pre-push" | "pre-merge-commit";
  readonly durationMs: number;
  readonly exitCode: number;
};

export type MetricRecord = PreCommitMetric | FullHookMetric;

export const METRICS_PATH = ".vet-metrics.jsonl";

export async function appendMetric(
  record: MetricRecord,
  metricsPath = METRICS_PATH,
): Promise<void> {
  const file = Bun.file(metricsPath);
  const prior = (await file.exists()) ? await file.text() : "";
  const body =
    prior.length === 0 || prior.endsWith("\n") ? prior : `${prior}\n`;
  await Bun.write(metricsPath, `${body}${JSON.stringify(record)}\n`);
}
