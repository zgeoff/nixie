type Env = Readonly<Record<string, string | undefined>>;

// The package scripts that fill what a test run reads, in the order they run. The bundle builds
// run one at a time, because a host with little memory runs them too.
export const prepSteps = ['models', 'test:chromium', 'test:bundles', 'test:templates'] as const;

interface PrepIO {
  readonly env: Env;
  readonly log: (line: string) => void;
}

// Setup takes minutes on a cold checkout and prints nothing of its own, so a line says when each
// step starts and ends. A failing step stops the chain with its exit code.
export function prepareTests(io: PrepIO, steps: readonly string[] = prepSteps): number {
  const prepStart = performance.now();

  for (const step of steps) {
    io.log(`prep: ${step}`);

    const stepStart = performance.now();

    const result = Bun.spawnSync(['bun', 'run', step], {
      env: { ...io.env },
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
    });

    const elapsedMs = Math.round(performance.now() - stepStart);

    // A step that a signal killed has no exit code, and it must still fail the run.
    if (result.exitCode !== 0) {
      const code = result.exitCode ?? 1;

      const cause =
        result.exitCode === null ? `signal ${String(result.signalCode)}` : `exit code ${code}`;

      io.log(`prep: ${step} failed with ${cause} after ${elapsedMs} ms`);

      return code;
    }

    io.log(`prep: ${step} done in ${elapsedMs} ms`);
  }

  const seconds = ((performance.now() - prepStart) / 1000).toFixed(1);

  io.log(`prep done in ${seconds} s, starting tests`);

  return 0;
}

if (import.meta.main) {
  process.exit(
    prepareTests({
      env: process.env,
      log: (line) => {
        console.log(line);
      },
    }),
  );
}
