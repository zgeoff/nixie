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
    wake: pickWake(post),
    ...(post.wake === false ? {} : { wakeChain }),
    ...from,
    ...(post.dueAtMs === undefined ? {} : { dueAtMs: post.dueAtMs }),
  };

  // A feature's own post, such as a trigger's note, is never read as the user's words.
  const kind = match(message.author.kind)
    .with('reminder', () => 'inbox-reminder' as const)
    .with('feature', () => 'inbox-trigger' as const)
    .with('user', 'agent', () => 'inbox-user' as const)
    .exhaustive();

  for (const recipient of post.recipients) {
    const result =
      message.author.kind === 'agent'
        ? await messages.deliver(wired, recipient.inboxID, 'inbox-agent', {
            ...delivery,
            value: {
              ...message.words,
              agentID: message.author.agentID,
              agentName: message.replyAuthor?.name ?? null,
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

function pickWake(post: OrdinaryDelivery) {
  if (post.wake === false) {
    return false;
  }

  return post.wakeAtMs === undefined ? true : { atMs: post.wakeAtMs };
}
