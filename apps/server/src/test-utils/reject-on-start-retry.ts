import type { NixieProcess } from '@heynixie/testing';
import { waitForCondition } from '@heynixie/testing';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

interface ExitState {
  readonly hasExited: boolean;
}

// nixie retries a failing start step with no end, such as on a sandbox host whose version the
// client refuses, so without this a test ends at its lane's limit with no cause. With no retry
// read before ready, it settles as ready does, so an exit before ready still fails the wait.
export async function rejectOnStartRetry(
  ready: Promise<unknown>,
  nixie: Pick<NixieProcess, 'readStdout'>,
  state: ExitState,
): Promise<void> {
  const settled = { isDone: false };

  ignoreRejection(
    (async () => {
      await Promise.allSettled([ready]);

      settled.isDone = true;
    })(),
    'the caller reads the same failure from ready below',
  );

  const readRetryLine = () => findRetryLine(nixie.readStdout());

  await waitForCondition(() => settled.isDone || state.hasExited || readRetryLine() !== undefined, {
    timeoutMs: Number.POSITIVE_INFINITY,
  });

  const retry = readRetryLine();

  if (!settled.isDone && retry !== undefined) {
    throw new Error(
      `nixie retried its start step ${String(retry['step'])}: ${String(retry['message'])}`,
    );
  }

  await ready;
}

type LogLine = Readonly<Record<string, unknown>>;

const logLineSchema = z.record(z.string(), z.unknown()).readonly();

// The watch runs on every start, so it reads only whole lines that name the retry, and a line it
// cannot parse never fails a start.
function findRetryLine(stdout: string): LogLine | undefined {
  const whole = stdout.split('\n').slice(0, -1);

  return whole
    .filter((line) => line.startsWith('{') && line.includes('"start.retry"'))
    .map((line) => logLineSchema.safeParse(parseJSONLine(line)).data)
    .find((line) => line?.['event'] === 'start.retry');
}

function parseJSONLine(line: string): unknown {
  try {
    const parsed: unknown = JSON.parse(line);

    return parsed;
  } catch {
    return null;
  }
}
