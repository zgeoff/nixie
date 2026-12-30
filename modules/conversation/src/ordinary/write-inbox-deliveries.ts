import type { WiredTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { createInboxMessageTypes } from './create-inbox-message-types.ts';
import type { OrdinaryDelivered, OrdinaryDelivery, OrdinaryOptions } from './types.ts';

export async function writeInboxDeliveries(
  wired: WiredTx,
  post: OrdinaryDelivery,
  messages: Threads<ReturnType<typeof createInboxMessageTypes>>,
  giveWithoutRecipients: NonNullable<OrdinaryOptions['giveWithoutRecipients']>,
): Promise<OrdinaryDelivered> {
  if (post.recipients.length === 0) {
    const refused = await giveWithoutRecipients(wired, post);

    return refused ?? { kind: 'accepted', wokenInboxIDs: [], wakeLimitReached: false };
  }

  const wokenInboxIDs: string[] = [];
  let wakeLimitReached = false;
  const message = post.message;

  const nativeSource =
    post.resetsWakeCount || post.sourceInboxID === null
      ? {}
      : { from: { thread: post.sourceInboxID } };

  const from = post.action === null ? nativeSource : { from: { action: post.action } };

  const delivery = {
    key: message.messageID,
    reference: { type: 'conversation.message', id: message.messageID } as const,
    wake: true,
    wakeChain: post.resetsWakeCount
      ? ({ kind: 'reset' } as const)
      : ({
          kind: 'peer',
          ...(post.sourceInboxID === null ? {} : { from: post.sourceInboxID }),
        } as const),
    ...from,
    ...(post.dueAtMs === undefined ? {} : { dueAtMs: post.dueAtMs }),
  };

  const kind = message.author.kind === 'reminder' ? 'inbox-reminder' : 'inbox-user';

  for (const recipient of post.recipients) {
    const result =
      message.author.kind === 'agent'
        ? await messages.deliver(wired, recipient.inboxID, 'inbox-agent', {
            ...delivery,
            value: {
              ...message.words,
              agentID: message.author.agentID,
              originThreadID: message.originThreadID,
            },
          })
        : await messages.deliver(wired, recipient.inboxID, kind, {
            ...delivery,
            value: message.words,
          });

    if (result.kind === 'no-file' || result.kind === 'too-many-files') {
      return result;
    }

    invariant(result.kind === 'accepted', 'an active participant must have an open inbox');

    wakeLimitReached ||= 'wakeLimitReached' in result && result.wakeLimitReached;

    if (result.wakes) {
      wokenInboxIDs.push(recipient.inboxID);
    }
  }

  return { kind: 'accepted', wokenInboxIDs, wakeLimitReached };
}
