import type { WriteTx } from '@heynixie/kernel';
import { formatTriggerNote } from '@heynixie/threads';
import type { TriggerNote } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { ChatScope } from '../chat/types.ts';
import { readActiveParticipants } from './read-active-participants.ts';
import type { DeliverOrdinary, OrdinaryOptions } from './types.ts';
import { writeMessage } from './write-message.ts';

// Posts the one message that carries a trigger's note to its thread, and delivers it to each agent
// that the trigger wakes. A trigger that wakes nobody still posts it. No draft in progress is
// interrupted.
export async function writeTriggerNote(
  tx: WriteTx<ChatScope>,
  note: TriggerNote,
  deliver: DeliverOrdinary,
  readAgentName: OrdinaryOptions['readAgentName'],
): Promise<void> {
  const participants = await readActiveParticipants(tx, note.threadID, readAgentName);

  const written = await writeMessage(
    tx,
    {
      key: note.key,
      threadID: note.threadID,
      author: { kind: 'feature', feature: 'conversation' },
      words: { text: formatTriggerNote(note) },
      recipients: participants.filter((one) => note.hearers.includes(one.inboxID)),
      ...(note.wake === true ? {} : { wakeAtMs: note.wake.atMs }),
      ...(note.dueAtMs === undefined ? {} : { dueAtMs: note.dueAtMs }),
    },
    deliver,
  );

  invariant(written.kind === 'accepted', 'a note without files cannot be refused');
}
