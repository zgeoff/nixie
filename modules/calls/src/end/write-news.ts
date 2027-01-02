import type { WriteTx } from '@heynixie/kernel';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import type { ShownNews } from '../messages/render-news.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CallEnd, CallParts, CallRow, CallsScope } from '../types.ts';

interface News {
  readonly what: ShownNews['what'];
  readonly to: string;

  // How a ring ended, left out for an answered one.
  readonly endedBy?: CallEnd;
}

// Tells the inbox that rang once what became of its ring, and wakes it. One that has ended hears
// nothing.
export async function writeNews(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'messages'>,
  call: Pick<CallRow, 'call_id'>,
  news: News,
): Promise<void> {
  const name = parts.options.ownerName;

  await parts.messages.deliver(tx.wired, news.to, 'news', {
    key: `${call.call_id}/${news.what}`,
    value: {
      what: news.what,
      callID: toSubjectID(call.call_id, CALL_SUBJECT_TYPE),
      ownerName: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
      endedBy: news.endedBy ?? null,
    },

    wake: true,
  });
}
