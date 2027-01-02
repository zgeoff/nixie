import type { OrdinaryAuthor, RecordPlaceQuery } from './types.ts';

type Speaker = NonNullable<RecordPlaceQuery['include']>[number];

// Who a message of a thread counts as in the log. A reply is the assistant's own.
export function pickRecordSpeaker(author: OrdinaryAuthor, isReply: boolean): Speaker {
  if (author.kind === 'user') {
    return 'user';
  }

  return isReply ? 'assistant' : 'others';
}
