import type { ReadTx } from '@heynixie/kernel';
import { USED_INTERVAL_MS } from '../constants.ts';
import { digestToken } from '../secrets/digest-token.ts';
import type { DeviceScope, TokenSession } from '../types.ts';
import { isSessionLive } from './is-session-live.ts';
import { readSession } from './read-session.ts';

// The live session a request's token belongs to. isUseDue says an hour has passed since the
// session's recorded use.
export async function readTokenSession(
  tx: ReadTx<DeviceScope>,
  token: string,
): Promise<TokenSession> {
  const session = await readSession(tx, 'token_digest', digestToken(tx, token));

  if (session === undefined || !isSessionLive(session, tx.nowMs)) {
    return { kind: 'refused' };
  }

  return {
    kind: 'live',
    sessionID: session.session_id,
    isUseDue: tx.nowMs - session.last_used_at_ms >= USED_INTERVAL_MS,
  };
}
