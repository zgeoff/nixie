import { WringerError } from '@wringer/core';
import { pickMailRefusal } from './pick-mail-refusal.ts';
import type { MailState } from './pick-mail-refusal.ts';
import { runProdKubectl } from './run-prod-kubectl.ts';
import type { Env } from './types.ts';

// 2 reads, because nixie reads the mailbox every 30 seconds unless you set another time.
const MIN_WINDOW_MS = 60_000;

// How the assistant's mailbox does, from nixie's log. A read that works writes no line, so a shorter
// window would pass before nixie had read the mailbox again.
export async function readProdMail(env: Env, sinceMs: number): Promise<MailState> {
  const windowMs = Date.now() - sinceMs;

  if (windowMs < MIN_WINDOW_MS) {
    throw new WringerError('usage', {
      message: `the check mail went ${String(Math.round(windowMs / 1000))} s ago, which holds fewer than 2 reads of the mailbox`,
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
