import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { writeHappened } from '../record/write-happened.ts';
import type { CodingScope, SessionRow, TrailEvent } from '../types.ts';

// Saves what the trail says of one followed session. An event that another read brought already lands
// once, and an answer to a message that nixie never sent is left out.
export async function writeTrailEvents(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  events: readonly TrailEvent[],
): Promise<void> {
  for (const event of events) {
    const isNews = await probeIsNews(tx, session.session_id, event);

    if (isNews) {
      await writeTrailEvent(tx, session, event);
    }
  }
}

async function probeIsNews(
  tx: WriteTx<CodingScope>,
  sessionID: string,
  event: TrailEvent,
): Promise<boolean> {
  const saved = await tx.db
    .selectFrom('coding_history')
    .select('event_id')
    .where('session_id', '=', sessionID)
    .where('event_key', '=', event.key)
    .executeTakeFirst();

  if (saved !== undefined) {
    return false;
  }

  if (event.kind !== 'answered' && event.kind !== 'unanswered') {
    return true;
  }

  // One whose message is still on its way out may be the answer to it.
  const question = await tx.db
    .selectFrom('coding_questions')
    .select('action_id')
    .where('session_id', '=', sessionID)
    .where((where) =>
      where.or([where('message_ref', 'is', null), where('message_ref', '=', event.messageRef)]),
    )
    .executeTakeFirst();

  return question !== undefined;
}

function writeTrailEvent(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  event: TrailEvent,
): Promise<void> {
  const common = { atMs: event.atMs, eventKey: event.key };

  return match(event)
    .with({ kind: 'note' }, (note) =>
      writeHappened(tx, session, {
        ...common,
        what: note.label,
        messageRef: null,
        text: note.text,
      }),
    )
    .with({ kind: 'answered' }, { kind: 'unanswered' }, (answer) =>
      writeHappened(tx, session, {
        ...common,
        what: answer.kind,
        messageRef: answer.messageRef,
        text: answer.text,
      }),
    )
    .with({ kind: 'touched' }, () => Promise.resolve())
    .exhaustive();
}
