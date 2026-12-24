import type { UsedFunctions } from '@heynixie/script-replay';
import { z } from 'zod';
import { getScriptCheckPath } from './get-script-check-path.ts';

const usedFunction = z.object({ area: z.string(), name: z.string(), line: z.number() });

const usedFunctions: z.ZodType<UsedFunctions> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('found'), functions: z.array(usedFunction) }),
  z.object({ kind: z.literal('refused'), message: z.string() }),
]);

// A read takes well under a second. A crash can take longer than this to end, while the host keeps
// a dump of it.
const READ_LIMIT_MS = 3000;

// Reads a script's syntax in a process of its own, with nothing of nixie's environment. A script that
// nests deep enough overflows the parser's stack, which ends the whole process that it runs in.
export async function readUsedFunctions(code: string): Promise<UsedFunctions> {
  const child = Bun.spawn(
    [process.execPath, '--no-env-file', '--config=/dev/null', getScriptCheckPath()],
    {
      env: {},
      stdin: new Blob([code]),
      stdout: 'pipe',
      stderr: 'ignore',
      timeout: READ_LIMIT_MS,
      killSignal: 'SIGKILL',
    },
  );

  const [text] = await Promise.all([child.stdout.text(), child.exited]);

  return child.exitCode === 0
    ? usedFunctions.parse(JSON.parse(text))
    : { kind: 'refused', message: 'nests too deep to read. Write it with fewer levels' };
}
