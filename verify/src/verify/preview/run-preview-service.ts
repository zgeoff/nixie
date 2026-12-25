import { WringerError } from '@wringer/core';
import { z } from 'zod';
import { pickServiceRefusal } from './pick-service-refusal';

type Env = Readonly<Record<string, string | undefined>>;

// Runs one command of the preview service's CLI, which reads the service's address and the token
// from the environment, and returns the JSON it printed.
export async function runPreviewService(
  env: Env,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<unknown> {
  const serviceURL = env['STICKYBEAK_URL'];
  const token = env['STICKYBEAK_TOKEN'];

  if (serviceURL === undefined || serviceURL === '' || token === undefined || token === '') {
    throw new WringerError('environment', {
      message: 'The preview target needs STICKYBEAK_URL and STICKYBEAK_TOKEN.',
      hint: "Set STICKYBEAK_URL to the preview service's address and STICKYBEAK_TOKEN to your token for it.",
    });
  }

  // the package exports no subpath, so its command is found beside its package.json
  const manifest = Bun.fileURLToPath(import.meta.resolve('@stickybeak/cli/package.json'));

  const command = new URL('dist/stickybeak.js', Bun.pathToFileURL(manifest));

  const child = Bun.spawn([process.execPath, Bun.fileURLToPath(command), ...args], {
    env: { ...env },
    stdout: 'pipe',
    stderr: 'pipe',
    ...(signal === undefined ? {} : { signal }),
  });

  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);

  if (exitCode !== 0) {
    // a command that the signal stopped printed no report of its own
    const failure =
      signal?.aborted === true
        ? { kind: 'unavailable', message: 'it gave no answer in time' }
        : parseFailure(stderr);

    throw new WringerError('environment', pickServiceRefusal(failure, serviceURL));
  }

  const output: unknown = JSON.parse(stdout);

  return output;
}

const failureSchema = z.object({
  error: z.object({ kind: z.string(), code: z.string().optional(), message: z.string() }),
});

// the CLI prints its error as the last line of stderr, which Bun's own warnings can come before
function parseFailure(stderr: string): {
  kind: string;
  code?: string | undefined;
  message: string;
} {
  const line = stderr.trim().split('\n').at(-1) ?? '';
  const report = line.startsWith('{') ? failureSchema.safeParse(JSON.parse(line)) : null;

  return report?.success === true
    ? report.data.error
    : { kind: 'bug', message: 'it stopped with no report' };
}
