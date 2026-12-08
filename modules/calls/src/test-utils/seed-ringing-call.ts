import { createShortID } from '@heynixie/db/database';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import { callStartedCodec } from '../record/call-started-codec';
import { readHeadSequence } from '../start/read-head-sequence';
import type { CallsContext } from '../types';

export interface SeededRingingCall {
  readonly callID: string;
  readonly taskID: string;
}

// A call that nixie started and nobody has answered yet: its task and its started record, in one
// transaction. No device carries it, so its carrying session is empty until an answer sets one.
export function seedRingingCall(context: CallsContext): Promise<SeededRingingCall> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const callID = createShortID();

    const seedThrough = await readHeadSequence(tx);
    const taskID = await context.createTask(tx, { callID, seedThrough });

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: callStartedCodec.kind,
        definitions: context.definitions(),
        thread: conversationTaskID,
        payload: callStartedCodec.encode({
          callID,
          taskID,
          startedBy: 'nixie',
          carryingSession: '',
        }),
      },
    ]);

    return { callID, taskID };
  });
}
