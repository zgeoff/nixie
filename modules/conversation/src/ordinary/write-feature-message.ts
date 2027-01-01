import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope } from '../chat/types.ts';
import { readActiveParticipants } from './read-active-participants.ts';
import { readReceipt } from './read-receipt.ts';
import type { DeliverOrdinary, MessageAbout, OrdinaryOptions } from './types.ts';
import { writeMessage } from './write-message.ts';

export interface FeaturePost {
  // One post for each key of a feature, however often it is asked for.
  readonly key: string;
  readonly threadID: string;
  readonly feature: string;
  readonly text: string;
  readonly about?: MessageAbout;

  // The inboxes that the post wakes. One that takes no part in the thread hears nothing.
  readonly wakeInboxIDs: readonly string[];
}

// Posts a feature's message to a thread. Every agent that takes part gets it, and only those named
// wake for it.
export async function writeFeatureMessage(
  tx: WriteTx<ChatScope>,
  post: FeaturePost,
  deliver: DeliverOrdinary,
  readAgentName: OrdinaryOptions['readAgentName'],
): Promise<void> {
  const key = `feature/${post.feature}/${post.key}`;

  if ((await readReceipt(tx, key)) !== null) {
    return;
  }

  const recipients = await readActiveParticipants(tx, post.threadID, readAgentName);

  const written = await writeMessage(
    tx,
    {
      threadID: post.threadID,
      key,
      author: { kind: 'feature', feature: post.feature },
      words: { text: post.text },
      recipients,
      wakeInboxIDs: post.wakeInboxIDs,
      ...(post.about === undefined ? {} : { about: post.about }),
    },
    deliver,
  );

  invariant(written.kind === 'accepted', 'a post without files cannot be refused');
}
