import type { WiredTx } from '@heynixie/kernel';
import type { Threads } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { createInboxMessageTypes } from './create-inbox-message-types.ts';
import type { OrdinaryDelivered, OrdinaryDelivery, OrdinaryOptions } from './types.ts';

export async function writeInboxDeliveries(
  wired: WiredTx,
  post: OrdinaryDelivery,
  messages: Threads<ReturnType<typeof createInboxMessageTypes>>,
  giveWithoutRecipients: OrdinaryOptions['giveWithoutRecipients'],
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

  const wakeChain = post.resetsWakeCount
    ? ({ kind: 'reset' } as const)
    : ({
        kind: 'peer',
        ...(post.sourceInboxID === null ? {} : { from: post.sourceInboxID }),
      } as const);

  const delivery = {
    key: message.messageID,
    reference: post.reference ?? ({ type: 'conversation.message', id: message.messageID } as const),
    ...from,
    ...(post.dueAtMs === undefined ? {} : { dueAtMs: post.dueAtMs }),
  };

  // A feature's own post, such as a trigger's note, is never read as the user's words. The
  // conversation's own posts are nixie's words, and another feature's post is text from outside.
  const kind = match(message.author)
    .with({ kind: 'reminder' }, () => 'inbox-reminder' as const)
    .with({ kind: 'feature', feature: 'conversation' }, () => 'inbox-trigger' as const)
    .with({ kind: 'feature' }, () => 'inbox-feature' as const)
    .with({ kind: 'user' }, { kind: 'agent' }, () => 'inbox-user' as const)
    .exhaustive();

  for (const recipient of post.recipients) {
    const isNamed = post.wakeInboxIDs?.includes(recipient.inboxID) ?? true;
    const wake = isNamed ? pickWake(post) : false;
    const addressed = { ...delivery, wake, ...(wake === false ? {} : { wakeChain }) };

    const result =
      message.author.kind === 'agent'
        ? await messages.deliver(wired, recipient.inboxID, 'inbox-agent', {
            ...addressed,
            value: {
              ...message.words,
              agentID: message.author.agentID,
              agentName: message.replyAuthor?.name ?? null,
              originThreadID: message.originThreadID,
            },
          })
        : await messages.deliver(wired, recipient.inboxID, kind, {
            ...addressed,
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

function pickWake(post: OrdinaryDelivery) {
  if (post.wake === false) {
    return false;
  }

  return post.wakeAtMs === undefined ? true : { atMs: post.wakeAtMs };
}
