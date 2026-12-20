import path from "node:path";
import { EXIT_CODES, type InterruptSignal } from "../vet/exit-status.ts";
import { startStreamCapture } from "../vet/stream-capture.ts";
import type { StepOutcome } from "../vet/step-result.ts";

export type Capture = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

type CaptureOptions = {
  readonly env?: Record<string, string | undefined>;
};

export type CommandStepOptions = {
  readonly cwd?: string;
  readonly signal?: AbortSignal;
  readonly interruptSignal?: InterruptSignal;
  readonly killTimeoutMs?: number | null;
  readonly env?: Record<string, string | undefined>;
};

const ROOT = path.resolve(import.meta.dir, "..");
const ABORT_DRAIN_TIMEOUT_MS = 250;
const DEFAULT_KILL_TIMEOUT_MS = 3000;

type SpawnResult =
  | { readonly ok: true; readonly proc: ReturnType<typeof Bun.spawn> }
  | { readonly ok: false; readonly outcome: StepOutcome };

type ProcessOutput =
  | { readonly ok: true; readonly stdout: string; readonly stderr: string }
  | {
      readonly ok: false;
      readonly stdout: string;
      readonly stderr: string;
      readonly error: unknown;
    };

type AbortWatch = {
  readonly wasAborted: () => boolean;
  readonly dispose: () => void;
};

export async function capture(
  argv: readonly string[],
  options: CaptureOptions = {},
): Promise<Capture> {
  const proc = Bun.spawn([...argv], {
    stdout: "pipe",
    stderr: "pipe",
    env: buildSpawnEnv(options.env),
  });
  const [stdout, stderr] = await Promise.all([
    readStream(proc.stdout),
    readStream(proc.stderr),
  ]);
  const exitCode = await proc.exited;
  return { exitCode: exitCode ?? 1, stdout, stderr };
}

export function runCommandStep(
  argv: readonly string[],
  options: CommandStepOptions = {},
): Promise<StepOutcome> {
  if (options.signal?.aborted)
    return Promise.resolve({ kind: "cancelled", stdout: "", stderr: "" });
  const spawned = spawnCommand(argv, options);
  if (spawned.ok) return captureProcess(spawned.proc, options);
  return Promise.resolve(spawned.outcome);
}

function spawnCommand(
  argv: readonly string[],
  options: CommandStepOptions,
): SpawnResult {
  try {
    const proc = Bun.spawn([...argv], {
      cwd: options.cwd ?? ROOT,
      stdout: "pipe",
      stderr: "pipe",
      detached: true,
      env: buildSpawnEnv(options.env),
    });
    return { ok: true, proc };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      outcome: {
        kind: "failed",
        exitCode: EXIT_CODES.spawnError,
        stdout: "",
        stderr: `${message}\n`,
        spawnError: message,
      },
    };
  }
}

async function captureProcess(
  proc: ReturnType<typeof Bun.spawn>,
  options: CommandStepOptions,
): Promise<StepOutcome> {
  const abortWatch = watchAbort(proc, options);
  const stdoutCapture = startStreamCapture(proc.stdout);
  const stderrCapture = startStreamCapture(proc.stderr);
  try {
    const exitCode = await proc.exited;
    const aborted = abortWatch.wasAborted();
    abortWatch.dispose();
    const output = await collectOutput(stdoutCapture, stderrCapture, aborted);
    return processOutcome(exitCode, output, aborted);
  } finally {
    abortWatch.dispose();
  }
}

function watchAbort(
  proc: ReturnType<typeof Bun.spawn>,
  options: CommandStepOptions,
): AbortWatch {
  const signal = options.signal;
  const interruptSignal = options.interruptSignal ?? "SIGTERM";
  const killTimeoutMs =
    options.killTimeoutMs === undefined
      ? DEFAULT_KILL_TIMEOUT_MS
      : options.killTimeoutMs;
  let aborted = false;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const onAbort = () => {
    aborted = true;
    signalProcessGroup(proc, interruptSignal);
    if (killTimeoutMs !== null)
      killTimer = setTimeout(
        () => signalProcessGroup(proc, "SIGKILL"),
        killTimeoutMs,
      );
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });
  return {
    wasAborted: () => aborted,
    dispose: () => {
      if (killTimer !== undefined) clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

async function collectOutput(
  stdoutCapture: ReturnType<typeof startStreamCapture>,
  stderrCapture: ReturnType<typeof startStreamCapture>,
  aborted: boolean,
): Promise<ProcessOutput> {
  const timeout = aborted ? ABORT_DRAIN_TIMEOUT_MS : null;
  const [stdout, stderr] = await Promise.all([
    stdoutCapture.wait(timeout),
    stderrCapture.wait(timeout),
  ]);
  if (aborted) return { ok: true, stdout: stdout.text, stderr: stderr.text };
  if (stdout.ok) {
    if (stderr.ok)
      return { ok: true, stdout: stdout.text, stderr: stderr.text };
    return {
      ok: false,
      stdout: stdout.text,
      stderr: stderr.text,
      error: stderr.error,
    };
  }
  return {
    ok: false,
    stdout: stdout.text,
    stderr: stderr.text,
    error: stdout.error,
  };
}

function processOutcome(
  exitCode: number,
  output: ProcessOutput,
  aborted: boolean,
): StepOutcome {
  if (aborted)
    return { kind: "cancelled", stdout: output.stdout, stderr: output.stderr };
  if (!output.ok) {
    const message =
      output.error instanceof Error
        ? output.error.message
        : String(output.error);
    return {
      kind: "failed",
      exitCode: EXIT_CODES.unexpectedError,
      stdout: output.stdout,
      stderr: `${message}\n`,
    };
  }
  if (exitCode === 0) return { kind: "passed" };
  return {
    kind: "failed",
    exitCode,
    stdout: output.stdout,
    stderr: output.stderr,
  };
}

function signalProcessGroup(
  proc: ReturnType<typeof Bun.spawn>,
  signal: InterruptSignal | "SIGKILL",
): void {
  try {
    process.kill(-proc.pid, signal);
  } catch {
    try {
      proc.kill(signal);
    } catch {
      return;
    }
  }
}

function buildSpawnEnv(
  extra: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  const env = { ...process.env, ...extra };
  const localBin = path.join(ROOT, "node_modules", ".bin");
  const current = env.PATH ?? "";
  if (!current.split(path.delimiter).includes(localBin))
    env.PATH =
      current.length === 0
        ? localBin
        : `${localBin}${path.delimiter}${current}`;
  return env;
}

function readStream(
  stream: ReadableStream<Uint8Array> | number | null | undefined,
): Promise<string> {
  if (stream == null || typeof stream === "number") return Promise.resolve("");
  return new Response(stream).text();
}
