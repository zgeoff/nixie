import type { NoticeSend } from '../notice/send-notice-to-all';
import { sendNoticeToAll } from '../notice/send-notice-to-all';
import type { PushNotice } from '../types';

// Returns how many push services took the ring's notice. A ring is over in seconds, so a push
// service that asks for a retry gets none, and the notice never holds the reason for the ring.
export async function sendRingNotice(send: NoticeSend, link: string): Promise<number> {
  const notice: PushNotice = { level: 'loud', count: 0, sentence: 'ring', link };

  const targets = await send.subscriptions.read();
  const results = await sendNoticeToAll(send, targets, notice);

  return results.filter((outcome) => outcome.result.status === 'sent').length;
}
