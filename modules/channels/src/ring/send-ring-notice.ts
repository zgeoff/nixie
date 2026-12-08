import type { NoticeSend } from '../notice/send-notice-to-all';
import { sendNoticeToAll } from '../notice/send-notice-to-all';
import type { PushNotice } from '../types';

export interface RingNotice {
  // the answer screen of the call
  readonly link: string;

  // The time the ring has left, after which a push service drops the notice, or null when the ring
  // must send nothing. It is read after the subscriptions, just before the sends.
  readonly readTimeToLiveSeconds: () => Promise<number | null>;
}

// Returns how many push services took the ring's notice. A ring is over in seconds, so a push
// service that asks for a retry gets none, and the notice never holds the reason for the ring.
export async function sendRingNotice(send: NoticeSend, ring: RingNotice): Promise<number> {
  const targets = await send.subscriptions.read();
  const timeToLiveSeconds = await ring.readTimeToLiveSeconds();

  if (timeToLiveSeconds === null) {
    return 0;
  }

  const notice: PushNotice = {
    level: 'loud',
    count: 0,
    sentence: 'ring',
    link: ring.link,
    timeToLiveSeconds,
  };

  const results = await sendNoticeToAll(send, targets, notice);

  return results.filter((outcome) => outcome.result.status === 'sent').length;
}
