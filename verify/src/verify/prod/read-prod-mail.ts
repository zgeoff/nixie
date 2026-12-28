import { WringerError } from '@wringer/core';
import { pickMailRefusal } from './pick-mail-refusal.ts';
import type { MailState } from './pick-mail-refusal.ts';
import { runProdKubectl } from './run-prod-kubectl.ts';
import type { Env } from './types.ts';

const MIN_WINDOW_MS = 60_000;

// Only health changes reach the log. Elapsed time cannot prove a poll ran.
export async function readProdMail(env: Env, sinceMs: number): Promise<MailState> {
  const windowMs = Date.now() - sinceMs;

  if (windowMs < MIN_WINDOW_MS) {
    throw new WringerError('usage', {
      message: `the check mail went ${String(Math.floor(windowMs / 1000))} s ago. Allow 60 s because fewer than 2 reads may fit at the default interval`,
      hint: 'Run `prod mail` again at least 60 s after the check mail went.',
    });
  }

  const logText = await runProdKubectl(env, ['logs', 'nixie-0', '--container', 'nixie']);

  const read = pickMailRefusal(logText, sinceMs);

  if (read.refusal !== null) {
    throw new WringerError('check-failed', { message: read.refusal });
  }

  return read.state;
}
