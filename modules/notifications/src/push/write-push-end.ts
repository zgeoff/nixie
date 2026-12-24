import type { WriteTx } from '@heynixie/kernel';
import { NOTICE_SUBJECT_TYPE } from '../constants.ts';
import { readNotice } from '../state/read-notice.ts';
import type { NotificationsOptions, NotificationsScope, PushEnd } from '../types.ts';

export interface PushEnded {
  readonly noticeID: string;
  readonly browserID: string;
  readonly outcome: PushEnd;

  // What the browser shows now, or null when the push changed nothing.
  readonly shownCount: number | null;
}

// Records what came of a push, once. The last push of a ring tells the calls how many it reached.
export async function writePushEnd(
  tx: WriteTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'calls'>,
  ended: PushEnded,
): Promise<void> {
  const push = await tx.db
    .selectFrom('notifications_pushes')
    .select('state')
    .where('notice_id', '=', ended.noticeID)
    .where('browser_id', '=', ended.browserID)
    .executeTakeFirst();

  if (push?.state !== 'asked') {
    return;
  }

  await tx.append({
    kind: 'notifications.pushed',
    subject: { type: NOTICE_SUBJECT_TYPE, id: ended.noticeID },
    clear: {
      browserID: ended.browserID,
      outcome: ended.outcome,
      shownCount: ended.shownCount,
    },
  });

  await writeRungOver(tx, options, ended.noticeID);
}

async function writeRungOver(
  tx: WriteTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'calls'>,
  noticeID: string,
): Promise<void> {
  const notice = await readNotice(tx, noticeID);

  if (notice === null || notice.cause_type === null || notice.cause_id === null) {
    return;
  }

  const pushes = await tx.db
    .selectFrom('notifications_pushes')
    .select('state')
    .where('notice_id', '=', noticeID)
    .execute();

  if (pushes.every((push) => push.state !== 'asked')) {
    await options.calls?.onRung(tx.wired, {
      cause: { type: notice.cause_type, id: notice.cause_id },
      reached: pushes.filter((push) => push.state === 'sent').length,
    });
  }
}
