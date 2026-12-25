import { WringerError } from '@wringer/core';
import { startProdKubectl } from './start-prod-kubectl.ts';
import type { Env } from './types.ts';

// What kubectl printed. A kubectl that fails fails the check.
export async function runProdKubectl(env: Env, args: readonly string[]): Promise<string> {
  const ran = await startProdKubectl(env, args);

  if (ran.exitCode !== 0) {
    throw new WringerError('check-failed', {
      message: `kubectl ${args.join(' ')} exited ${String(ran.exitCode)}: ${ran.stderr.trim()}`,
    });
  }

  return ran.stdout;
}
