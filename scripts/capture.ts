import path from "node:path";

export type Capture = {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
};

type CaptureOptions = {
  readonly env?: Record<string, string | undefined>;
};

export async function capture(
  argv: readonly string[],
  options: CaptureOptions = {},
): Promise<Capture> {
  const proc = Bun.spawn([...argv], {
    stdout: "pipe",
    stderr: "pipe",
    env: withLocalBin(options.env),
  });
  const [stdout, stderr] = await Promise.all([
    readStream(proc.stdout),
    readStream(proc.stderr),
  ]);
  const exitCode = await proc.exited;
  return { exitCode: exitCode ?? 1, stdout, stderr };
}

function withLocalBin(
  overrides?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...process.env,
    ...overrides,
  };
  const bin = path.resolve(import.meta.dir, "..", "node_modules", ".bin");
  const inherited = env.PATH ?? "";
  env.PATH =
    inherited.length === 0 ? bin : `${bin}${path.delimiter}${inherited}`;
  return env;
}

function readStream(
  stream: ReadableStream<Uint8Array> | number | null | undefined,
): Promise<string> {
  if (stream == null || typeof stream === "number") return Promise.resolve("");
  return new Response(stream).text();
}
