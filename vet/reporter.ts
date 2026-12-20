import type { GateEvent, GateOutcome } from "./gate-plan.ts";
import type { StepRowState } from "./step-result.ts";
import {
  SPINNER_FRAMES,
  formatCapturedOutput,
  formatDuration,
  formatSummaryLine,
  formatTtyFrame,
  notRunText,
  statusGlyph,
} from "./reporter-format.ts";

type FailureOutputPolicy = "bounded" | "complete";

export type ReporterMode = "quiet" | "tty" | "stream";

export type WritableTarget = {
  readonly write: (chunk: string) => unknown;
  readonly isTTY?: boolean;
  readonly columns?: number;
  readonly rows?: number;
};

export type ReporterOptions = {
  readonly mode?: ReporterMode | "auto";
  readonly completeFailureOutputStepIds?: readonly string[];
  readonly stream?: WritableTarget;
  readonly stdout?: { readonly write: (chunk: string) => unknown };
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly nowNs?: () => number;
  readonly tickIntervalMs?: number;
};

export type Reporter = {
  readonly onEvent: (event: GateEvent) => void;
  readonly dispose: () => void;
};

const CURSOR_HIDE = "\x1b[?25l";
const CURSOR_SHOW = "\x1b[?25h";

type ReporterState = {
  readonly options: ReporterOptions;
  readonly stream: WritableTarget;
  readonly stdout: { readonly write: (chunk: string) => unknown };
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly completeFailureOutputStepIds: ReadonlySet<string>;
  readonly nowNs: () => number;
  readonly useColor: boolean;
  mode: ReporterMode;
  gateStartedAtNs: number;
  rows: StepRowState[];
  rowsById: Map<string, StepRowState>;
  renderedLineCount: number;
  spinnerIndex: number;
  cursorHidden: boolean;
  disposed: boolean;
  ticker?: ReturnType<typeof setInterval>;
};

export function createReporter(options: ReporterOptions = {}): Reporter {
  const state = createState(options);
  return {
    onEvent: (event) => {
      if (!state.disposed) handleEvent(state, event);
    },
    dispose: () => disposeReporter(state),
  };
}

function createState(options: ReporterOptions): ReporterState {
  const stream = options.stream ?? process.stderr;
  const stdout = options.stdout ?? process.stdout;
  const env = options.env ?? process.env;
  const nowNs = options.nowNs ?? defaultNowNs;
  return {
    options,
    stream,
    stdout,
    env,
    completeFailureOutputStepIds: new Set(
      options.completeFailureOutputStepIds ?? [],
    ),
    nowNs,
    useColor: !(env.NO_COLOR !== undefined && env.NO_COLOR !== ""),
    mode:
      options.mode !== undefined && options.mode !== "auto"
        ? options.mode
        : "quiet",
    gateStartedAtNs: nowNs(),
    rows: [],
    rowsById: new Map(),
    renderedLineCount: 0,
    spinnerIndex: 0,
    cursorHidden: false,
    disposed: false,
  };
}

function handleEvent(state: ReporterState, event: GateEvent): void {
  switch (event.type) {
    case "gate:started":
      startGate(state, event);
      return;
    case "step:started":
      handleStepStarted(state, event);
      return;
    case "step:finished":
      handleStepFinished(state, event);
      return;
    case "step:skipped":
      handleStepSkipped(state, event);
      return;
    case "gate:finished":
      finishGate(state, event.outcome);
      return;
    default:
      return event satisfies never;
  }
}

function startGate(
  state: ReporterState,
  event: Extract<GateEvent, { readonly type: "gate:started" }>,
): void {
  state.mode = resolveDisplayMode({
    requested: state.options.mode,
    stream: state.stream,
    env: state.env,
    stepCount: event.steps.length,
  });
  state.gateStartedAtNs = state.nowNs();
  state.rows = event.steps.map((step) => ({ ...step, status: "pending" }));
  state.rowsById = new Map(state.rows.map((row) => [row.id, row]));
  if (state.mode === "tty") startTty(state);
  else if (state.mode === "stream")
    state.stream.write(`vet: running ${event.steps.length} checks\n`);
}

function startTty(state: ReporterState): void {
  state.stream.write(CURSOR_HIDE);
  state.cursorHidden = true;
  renderTty(state);
  state.ticker = setInterval(() => {
    state.spinnerIndex = (state.spinnerIndex + 1) % SPINNER_FRAMES.length;
    renderTty(state);
  }, state.options.tickIntervalMs ?? 100);
}

function handleStepStarted(
  state: ReporterState,
  event: Extract<GateEvent, { readonly type: "step:started" }>,
): void {
  const row = state.rowsById.get(event.id);
  if (row !== undefined) {
    row.status = "running";
    row.startedAtNs = state.nowNs();
  }
  if (state.mode === "tty") renderTty(state);
  else if (state.mode === "stream" && event.kind === "prepare")
    state.stream.write(`▸ ${event.label}...\n`);
}

function handleStepFinished(
  state: ReporterState,
  event: Extract<GateEvent, { readonly type: "step:finished" }>,
): void {
  const row = state.rowsById.get(event.id);
  if (row !== undefined) {
    row.status = event.status;
    row.durationMs = event.durationMs;
  }
  if (event.status === "cancelled") return;
  if (state.mode === "tty") renderTty(state);
  else if (state.mode === "stream")
    state.stream.write(
      `${statusGlyph(event.status)} ${event.label} (${formatDuration(event.durationMs)})\n`,
    );
}

function handleStepSkipped(
  state: ReporterState,
  event: Extract<GateEvent, { readonly type: "step:skipped" }>,
): void {
  const row = state.rowsById.get(event.id);
  if (row !== undefined) {
    row.status = "skipped";
    row.durationMs = 0;
  }
}

function finishGate(state: ReporterState, outcome: GateOutcome): void {
  stopTicker(state);
  if (!outcome.ok && outcome.reason === "invalid-plan") {
    restoreCursor(state);
    state.stream.write(`vet: invalid plan: ${outcome.planError}\n`);
    return;
  }
  const summary = formatSummaryLine(outcome, state.rows.length);
  if (state.mode === "tty") {
    renderTty(state, summary);
    restoreCursor(state);
    writeFailures(state, outcome);
  } else if (state.mode === "stream") {
    state.stream.write(`${summary}\n`);
    writeNotRunSummary(state, outcome);
    writeFailures(state, outcome);
  } else if (!outcome.ok) {
    writeNotRunSummary(state, outcome);
    writeFailures(state, outcome);
  }
}

function renderTty(state: ReporterState, summary?: string): void {
  const frame = formatTtyFrame({
    rows: state.rows,
    gateStartedAtNs: state.gateStartedAtNs,
    currentNs: state.nowNs(),
    spinnerIndex: state.spinnerIndex,
    maxWidth: Math.max(20, (state.stream.columns ?? 80) - 1),
    useColor: state.useColor,
    renderedLineCount: state.renderedLineCount,
    summary,
  });
  state.stream.write(frame.output);
  state.renderedLineCount = frame.lineCount;
}

function disposeReporter(state: ReporterState): void {
  if (state.disposed) return;
  state.disposed = true;
  stopTicker(state);
  restoreCursor(state);
}

function stopTicker(state: ReporterState): void {
  if (state.ticker === undefined) return;
  clearInterval(state.ticker);
  state.ticker = undefined;
}

function restoreCursor(state: ReporterState): void {
  if (!state.cursorHidden) return;
  state.stream.write(CURSOR_SHOW);
  state.cursorHidden = false;
}

function resolveDisplayMode(input: {
  readonly requested: ReporterOptions["mode"];
  readonly stream: WritableTarget;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stepCount: number;
}): ReporterMode {
  const { requested, stream, env, stepCount } = input;
  if (requested !== undefined && requested !== "auto") return requested;
  const plain = stream.isTTY !== true || Boolean(env.CI) || env.TERM === "dumb";
  const short = stream.rows !== undefined && stream.rows < stepCount + 3;
  return plain || short ? "stream" : "tty";
}

function writeFailures(state: ReporterState, outcome: GateOutcome): void {
  if (outcome.ok) return;
  for (const failure of outcome.failures) {
    state.stream.write(
      `vet: step "${failure.label}" failed (exit ${failure.exitCode})\n`,
    );
    const policy: FailureOutputPolicy = state.completeFailureOutputStepIds.has(
      failure.id,
    )
      ? "complete"
      : "bounded";
    if (failure.stdout.length > 0)
      state.stdout.write(formatCapturedOutput(failure.stdout, policy));
    if (failure.stderr.length > 0)
      state.stream.write(formatCapturedOutput(failure.stderr, policy));
  }
}

function writeNotRunSummary(state: ReporterState, outcome: GateOutcome): void {
  const skipped = outcome.steps.filter(
    (step) => step.status === "skipped",
  ).length;
  const cancelled = outcome.steps.filter(
    (step) => step.status === "cancelled",
  ).length;
  const parts = [
    ...(skipped > 0 ? [notRunText(skipped, "skipped")] : []),
    ...(cancelled > 0 ? [notRunText(cancelled, "cancelled")] : []),
  ];
  if (parts.length > 0) state.stream.write(`vet: ${parts.join(", ")}\n`);
}

function defaultNowNs(): number {
  return Bun.nanoseconds();
}
