import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS } from '../constants.ts';
import { parseWatched } from '../state/parse-watched.ts';
import type { CodingScope, HappenedKind, SessionRow } from '../types.ts';
import { writeCodingEvent } from './write-coding-event.ts';

interface Happening {
  readonly what: Exclude<HappenedKind, 'lost'>;
  readonly atMs: number;

  // The service's own key, or null for what nixie saw itself.
  readonly eventKey: string | null;
  readonly messageRef: string | null;
  readonly text: string | null;

  // The thread knows of it already, because it caused it.
  readonly isKnown?: true;
}

// Saves what a session did, with who hears of it as the watched events stand now.
export async function writeHappened(
  tx: WriteTx<CodingScope>,
  session: Pick<SessionRow, 'session_id' | 'watched'>,
  happening: Happening,
): Promise<void> {
  const what = happening.what;
  const isWatched = parseWatched(session).some((event) => event === what);
  const isAnswer = what === 'answered' || what === 'unanswered';

  await writeCodingEvent(tx, {
    kind: CODING_KINDS.happened,
    sessionID: session.session_id,
    clear: {
      what,
      atMs: happening.atMs,
      eventKey: happening.eventKey,
      messageRef: happening.messageRef,
      hasQuestion: what === 'waiting' && happening.text !== null,

      // The end reaches the thread also when nobody watches for it, and then wakes nothing.
      isHeard: happening.isKnown !== true && (isWatched || isAnswer || what === 'ended'),
      wakes: isWatched || isAnswer,
    },
    payload: { text: happening.text },
  });
}
