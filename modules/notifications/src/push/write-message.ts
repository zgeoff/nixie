import type { WriteTx } from '@heynixie/kernel';
import { NOTICE_SUBJECT_TYPE } from '../constants.ts';
import type { Message, NotificationsScope } from '../types.ts';

// Asks for one push of the words to each browser that is on, and returns how many there are.
export async function writeMessage(
  tx: WriteTx<NotificationsScope>,
  message: Message,
): Promise<number> {
  const browsers = await tx.db
    .selectFrom('notifications_browsers')
    .select('browser_id')
    .orderBy('browser_id')
    .execute();

  if (browsers.length > 0) {
    await tx.append({
      kind: 'notifications.message-asked',
      subject: tx.newSubject(NOTICE_SUBJECT_TYPE),
      clear: {
        isUrgent: message.isUrgent,
        link: message.link,
        browserIDs: browsers.map((browser) => browser.browser_id),
      },
      payload: { text: message.text },
    });
  }

  return browsers.length;
}
