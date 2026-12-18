import { findThreadInbox } from '@heynixie/agent';
import type { ResolveNoticeThread, ThreadInbox } from '@heynixie/agent';
import type { LateNotice, Outbox, OutboxReceipt, WiredTx } from '@heynixie/kernel';
import { resolveLateText } from './resolve-late-text.ts';
import type { LateTextOptions } from './resolve-late-text.ts';

export interface NoticeOutboxOptions extends LateTextOptions {
  readonly inboxes: readonly ThreadInbox[];

  // Asked in order; the first thread one names takes the notice.
  readonly resolvers: readonly ResolveNoticeThread[];
}

// Delivers each late notice to the thread that started the action, as a message in that thread's
// inbox. A notice no thread should hear of counts as delivered; a thread no inbox owns, a receiver
// that waits, and an action that has not settled each leave the notice in the kernel's outbox.
export function makeNoticeOutbox(options: NoticeOutboxOptions): Outbox {
  return async (tx, notice) => {
    const threadID = await resolveNoticeThread(options.resolvers, tx, notice);

    if (threadID === null) {
      return { kind: 'delivered' };
    }

    const inbox = findThreadInbox(options.inboxes, threadID);

    if (inbox === null) {
      return { kind: 'wait', reason: `no inbox owns the thread ${threadID}` };
    }

    const worded = await resolveLateText(options, notice, tx);

    if (worded.kind === 'wait') {
      return worded;
    }

    const text = worded.text;
    const later = notice.later;

    // Put off, back again and put off once more are each news of the same question.
    const turn = later === undefined ? '' : `:${String(later.untilMs)}:${String(later.isBack)}`;

    const received = await inbox.deliver(tx, threadID, {
      key: `notice:${notice.actionID}:${notice.result.kind}${turn}`,
      text,
      source: { type: 'kernel.action', id: notice.actionID },
    });

    return received.kind === 'accepted'
      ? { kind: 'delivered' }
      : ({ kind: 'wait', reason: received.reason } satisfies OutboxReceipt);
  };
}

async function resolveNoticeThread(
  resolvers: readonly ResolveNoticeThread[],
  tx: WiredTx,
  notice: LateNotice,
): Promise<string | null> {
  for (const resolver of resolvers) {
    const threadID = await resolver(tx, notice);

    if (threadID !== null) {
      return threadID;
    }
  }

  return null;
}
