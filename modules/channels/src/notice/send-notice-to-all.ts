import type { Logger } from '@heynixie/logger';
import { toErrorFields } from '@heynixie/logger';
import type { PushSubscriptions } from '../subscription/create-push-subscriptions';
import type { PushNotice, PushResult, PushSender, StoredPushTarget } from '../types';

export interface NoticeSend {
  readonly sender: PushSender;
  readonly subscriptions: PushSubscriptions;
  readonly log: Logger;
}

export interface TargetResult {
  readonly target: StoredPushTarget;
  readonly result: PushResult;
}

// Sends the notice to each target at once, and removes each subscription that its push service
// says no longer exists. A sender that throws counts as a failed send.
export async function sendNoticeToAll(
  send: NoticeSend,
  targets: readonly StoredPushTarget[],
  notice: PushNotice,
): Promise<readonly TargetResult[]> {
  const results = await Promise.all(
    targets.map(async (target) => ({ target, result: await sendOne(send, target, notice) })),
  );

  for (const outcome of results) {
    if (outcome.result.status === 'gone') {
      await send.subscriptions.remove(outcome.target);

      send.log('channels.subscription_removed', {}, 'warn');
    }
  }

  return results;
}

async function sendOne(
  send: NoticeSend,
  target: StoredPushTarget,
  notice: PushNotice,
): Promise<PushResult> {
  try {
    return await send.sender.send(target, notice);
  } catch (error) {
    send.log('channels.send_failed', toErrorFields(error), 'error');

    return { status: 'failed' };
  }
}
