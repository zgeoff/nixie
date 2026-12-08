import type { NoticeSend } from '../notice/send-notice-to-all';
import { sendNoticeToAll } from '../notice/send-notice-to-all';
import type { PushNotice } from '../types';

export type RingSendCheck<Reason> =
  | { readonly kind: 'send'; readonly timeToLiveSeconds: number }
  | { readonly kind: 'hold'; readonly reason: Reason };

export interface RingNotice<Reason> {
  // the answer screen of the call
  readonly link: string;

  // The time the ring has left, after which a push service drops the notice, or the reason the
  // ring must send nothing. It is read after the subscriptions, just before the sends.
  readonly readSendCheck: () => Promise<RingSendCheck<Reason>>;
}

export type RingNoticeResult<Reason> =
  | { readonly kind: 'sent'; readonly reached: number }
  | { readonly kind: 'held'; readonly reason: Reason };

// Returns how many push services took the ring's notice, or the reason the ring held it back. A
// ring is over in seconds, so a push service that asks for a retry gets none, and the notice never
// holds the reason for the ring.
export async function sendRingNotice<Reason>(
  send: NoticeSend,
  ring: RingNotice<Reason>,
): Promise<RingNoticeResult<Reason>> {
  const targets = await send.subscriptions.read();
  const check = await ring.readSendCheck();

  if (check.kind === 'hold') {
    return { kind: 'held', reason: check.reason };
  }

  const notice: PushNotice = {
    level: 'loud',
    count: 0,
    sentence: 'ring',
    link: ring.link,
    timeToLiveSeconds: check.timeToLiveSeconds,
  };

  const results = await sendNoticeToAll(send, targets, notice);

  return {
    kind: 'sent',
    reached: results.filter((outcome) => outcome.result.status === 'sent').length,
  };
}
