import type { NoticeSend } from '../notice/send-notice-to-all';
import { sendNoticeToAll } from '../notice/send-notice-to-all';
import type { PushNotice } from '../types';

export interface RingNotice {
  // the answer screen of the call
  readonly link: string;

  // the time the ring has left, after which a push service drops the notice
  readonly timeToLiveSeconds: number;
}

// Returns how many push services took the ring's notice. A ring is over in seconds, so a push
// service that asks for a retry gets none, and the notice never holds the reason for the ring.
export async function sendRingNotice(send: NoticeSend, ring: RingNotice): Promise<number> {
  const notice: PushNotice = {
    level: 'loud',
    count: 0,
    sentence: 'ring',
    link: ring.link,
    timeToLiveSeconds: ring.timeToLiveSeconds,
  };

  const targets = await send.subscriptions.read();
  const results = await sendNoticeToAll(send, targets, notice);

  return results.filter((outcome) => outcome.result.status === 'sent').length;
}
