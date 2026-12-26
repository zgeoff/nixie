import type { Next } from '@heynixie/script-replay';
import { CHILD_LIMIT_MS, CHILD_VARIABLE } from '../constants.ts';
import { parseNext } from '../protocol/parse-next.ts';
import type { ReplayJob } from '../protocol/types.ts';

// Replays in a new process, so nothing of one script is left for the next. A process that dies says
// nothing about its script, and one that the engine couldn't stop is out of time.
export async function runChild(job: ReplayJob): Promise<Next> {
  const child = Bun.spawn([process.execPath, '--no-env-file', '--config=/dev/null', Bun.main], {
    env: { [CHILD_VARIABLE]: '1' },
    stdin: new Blob([JSON.stringify(job)]),
    stdout: 'pipe',
    stderr: 'ignore',
  });

  const late = { is: false };

  const timer = setTimeout(() => {
    late.is = true;

    child.kill('SIGKILL');
  }, CHILD_LIMIT_MS);

  const [text] = await Promise.all([child.stdout.text(), child.exited]);

  clearTimeout(timer);

  if (late.is) {
    return { kind: 'limit', limit: 'time' };
  }

  return child.exitCode === 0 ? parseNext(text) : { kind: 'broke' };
}
