import type { SubjectID, WriteTx } from '@heynixie/kernel';
import { MESSAGE_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadsScope } from '../types.ts';

export const replyKey: unique symbol = Symbol('nixie.threads.reply');

export interface ReservedReply {
  readonly messageID: string;
  readonly [replyKey]: {
    readonly threadID: string;
    readonly message: {
      readonly type: typeof MESSAGE_SUBJECT_TYPE;
      readonly id: SubjectID<typeof MESSAGE_SUBJECT_TYPE>;
    };
    writing: boolean;
  };
}

// A streamed reply needs its ID before it has words to save.
export function reserveReply(tx: WriteTx<ThreadsScope>, threadID: string): Promise<ReservedReply> {
  const message = tx.newSubject(MESSAGE_SUBJECT_TYPE);

  return Promise.resolve({
    messageID: message.id,
    [replyKey]: { threadID, message, writing: false },
  });
}
