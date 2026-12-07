import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { conversationTaskID } from '@heynixie/tasks/task';
import { callAnsweredCodec } from '../record/call-answered-codec';
import type { CallsContext } from '../types';
import { readCall } from '../utils/read-call';

export type AnswerRefusal = 'CALL_NOT_FOUND' | 'WRONG_STATE';

export type AnswerResult =
  | { readonly status: 'answered'; readonly callID: string }
  | { readonly status: 'refused'; readonly error: AnswerRefusal };

export interface AnswerCall {
  readonly callID: string;

  // the identity ID of the device session that answers, which carries the call from here on
  readonly session: string;
}

// Answers a ringing call for one device session. The check and the answered record share one
// transaction, so of 2 devices that answer, the first carries the call and the second is refused.
export function answerCall(context: CallsContext, input: AnswerCall): Promise<AnswerResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<AnswerResult> => {
    const call = await readCall(tx, input.callID);

    if (call === null) {
      return { status: 'refused', error: 'CALL_NOT_FOUND' };
    }

    // the answering device asks again, as after a reply that got lost
    if (call.state === 'connecting' && call.carryingSession === input.session) {
      return { status: 'answered', callID: input.callID };
    }

    if (call.state !== 'ringing') {
      return { status: 'refused', error: 'WRONG_STATE' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: callAnsweredCodec.kind,
        definitions: context.definitions(),
        thread: conversationTaskID,
        payload: callAnsweredCodec.encode({
          callID: input.callID,
          carryingSession: input.session,
        }),
      },
    ]);

    return { status: 'answered', callID: input.callID };
  });
}
