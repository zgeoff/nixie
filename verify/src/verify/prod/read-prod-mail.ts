import { WringerError } from '@wringer/core';
import type { MailSourceState } from './pick-mail-source-refusal';
import { pickMailSourceRefusal } from './pick-mail-source-refusal';
import { runProdKubectl } from './run-prod-kubectl';

type Env = Readonly<Record<string, string | undefined>>;

// The source reads the inbox every 30 seconds, so a window of 2 polls shows a read after the send.
const minimumWindowMs = 60_000;

// Reads production nixie's mail source from its log: it must run, and no read may have failed since
// the round trip's check mail was sent. A successful read logs nothing, so the window must hold at
// least 2 polls.
export async function readProdMail(env: Env, sinceMs: number): Promise<MailSourceState> {
  const windowMs = Date.now() - sinceMs;

  if (windowMs < minimumWindowMs) {
    throw new WringerError('usage', {
      message: `the check mail was sent ${String(Math.round(windowMs / 1000))} s ago, which holds fewer than 2 of the source's reads`,
      hint: 'Run `prod mail` again at least 60 s after the round trip sent its mail.',
    });
  }

  const logText = await runProdKubectl(env, ['logs', 'nixie-0', '--container', 'nixie']);

  const read = pickMailSourceRefusal(logText, sinceMs);

  if (read.refusal !== null) {
    throw new WringerError('check-failed', { message: read.refusal });
  }

  return read.state;
}
