import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { wordsPayload } from '../record/words-payload.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readFollowedByExternalID } from '../state/read-followed-by-external-id.ts';
import { readKeptWords } from '../state/read-kept-words.ts';
import { readService } from '../state/read-service.ts';
import { toCodingID } from '../to-coding-id.ts';
import type { CodingID, CodingScope, SessionState } from '../types.ts';
import type { StartedSession } from './run-start-attempt.ts';
import type { StartIntent } from './start-intent.ts';

type SendOutcome =
  | { readonly kind: 'done'; readonly sent: StartedSession | null }
  | { readonly kind: 'failed' | 'abandoned'; readonly mayHaveGone?: true };

type StartOutcome =
  | { readonly kind: 'bound'; readonly codingID: CodingID; readonly state: SessionState }

  // Another record follows the session that the start landed on, and it stays.
  | { readonly kind: 'already-followed' }
  | { readonly kind: 'failed' }

  // The service may have the session, and nixie has no ID to follow or stop it by.
  | { readonly kind: 'lost' };

// Writes what became of a start or a join, in the commit that ends its send.
export async function writeStartOutcome(
  tx: WriteTx<CodingScope>,
  intent: StartIntent,
  outcome: SendOutcome,
): Promise<StartOutcome> {
  const sessionID = intent.codingID;

  const words = await readKeptWords(tx, intent.wordsID, wordsPayload);

  // A forget took the session while the send was out.
  if (words === null) {
    return { kind: 'failed' };
  }

  const started = outcome.kind === 'done' ? outcome.sent : null;

  if (started === null) {
    if (intent.kind === 'join') {
      return { kind: 'failed' };
    }

    const isLost = outcome.kind === 'done' || outcome.mayHaveGone === true;

    await writeCodingEvent(tx, {
      kind: isLost ? CODING_KINDS.lost : CODING_KINDS.startFailed,
      sessionID,
      clear: {},
    });

    return { kind: isLost ? 'lost' : 'failed' };
  }

  const first = await readFollowedByExternalID(tx, started.externalID);

  if (first !== null) {
    if (intent.kind === 'start') {
      await writeCodingEvent(tx, { kind: CODING_KINDS.startFailed, sessionID, clear: {} });
    }

    return { kind: 'already-followed' };
  }

  await writeCodingEvent(tx, {
    kind: CODING_KINDS.bound,
    sessionID,
    clear: {
      externalID: started.externalID,
      how: intent.kind === 'start' ? 'started' : 'joined',
      state: started.state,
      target: started.target,
      threadID: intent.threadID,
      watched: intent.watched,
      cursor: started.cursor,
    },
    payload: { name: words.name, brief: words.brief ?? '' },
  });

  const service = await readService(tx);

  // The disconnect let go of what nixie followed then, and this one landed after it.
  if (service?.serviceID !== intent.serviceID) {
    await writeCodingEvent(tx, {
      kind: CODING_KINDS.letGo,
      sessionID,
      clear: { reason: 'disconnected' },
    });
  }

  return { kind: 'bound', codingID: toCodingID(sessionID), state: started.state };
}
