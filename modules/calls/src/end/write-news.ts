import type { WriteTx } from '@heynixie/kernel';
import { CALL_SUBJECT_TYPE } from '../constants.ts';
import type { ShownNews } from '../messages/render-news.ts';
import { toSubjectID } from '../state/to-subject-id.ts';
import type { CallParts, CallRow, CallsScope } from '../types.ts';

interface News extends Partial<Pick<ShownNews, 'endedBy' | 'hasSummary' | 'reason'>> {
  readonly what: ShownNews['what'];
  readonly to: string;
  readonly wake: boolean;
  readonly minutes?: number;
}

// Tells a thread once what became of a call. One that has ended hears nothing.
export async function writeNews(
  tx: WriteTx<CallsScope>,
  parts: Pick<CallParts, 'options' | 'messages'>,
  call: Pick<CallRow, 'call_id' | 'thread_id'>,
  news: News,
): Promise<void> {
  const name = parts.options.ownerName;

  await parts.messages.deliver(tx.wired, news.to, 'news', {
    key: `${call.call_id}/${news.what}`,
    value: {
      what: news.what,
      callID: toSubjectID(call.call_id, CALL_SUBJECT_TYPE),
      threadID: toSubjectID(call.thread_id, 'threads.thread'),
      ownerName: `${name.charAt(0).toUpperCase()}${name.slice(1)}`,
      endedBy: news.endedBy ?? null,
      minutes: news.minutes ?? 0,
      hasSummary: news.hasSummary ?? false,
      reason: news.reason ?? null,
    },
    copies: [{ type: CALL_SUBJECT_TYPE, id: call.call_id }],
    wake: news.wake,
  });
}
