import type { ReadTx } from '@heynixie/kernel';
import { USED_INTERVAL_MS } from '../constants.ts';
import type { InputTimes } from '../lock/create-input-times.ts';
import { digestToken } from '../secrets/digest-token.ts';
import type { DeviceScope, LockedBy } from '../types.ts';
import { isSessionLive } from './is-session-live.ts';
import { readSession } from './read-session.ts';

export type TokenSession =
  | {
      readonly kind: 'live';
      readonly sessionID: string;
      readonly sessionKind: string;

      // An hour has passed since the session's recorded use.
      readonly isUseDue: boolean;
      readonly lock: LockedBy;
    }

  // The ended session, or null for a token nixie never issued.
  | { readonly kind: 'refused'; readonly sessionID: string | null };

// The session a request's token belongs to.
export async function readTokenSession(
  tx: ReadTx<DeviceScope>,
  inputs: InputTimes,
  token: string,
): Promise<TokenSession> {
  const session = await readSession(tx, 'token_digest', digestToken(tx, token));

  if (session === undefined || !isSessionLive(session, tx.nowMs)) {
    return { kind: 'refused', sessionID: session?.session_id ?? null };
  }

  return {
    kind: 'live',
    sessionID: session.session_id,
    sessionKind: session.session_kind,
    isUseDue: tx.nowMs - session.last_used_at_ms >= USED_INTERVAL_MS,
    lock: inputs.getLock(session, tx.nowMs).by,
  };
}
