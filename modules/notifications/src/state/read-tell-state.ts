import type { ReadTx } from '@heynixie/kernel';
import { pickNoticeState } from '../decide/pick-notice-state.ts';
import type { NoticeState } from '../decide/pick-notice-state.ts';
import type { NotificationsScope } from '../types.ts';
import { parseCovers } from './parse-notification-event.ts';
import { readToldCount } from './read-told-count.ts';
import type { ToldCount } from './read-told-count.ts';

export interface TellState extends NoticeState, ToldCount {
  readonly browserIDs: readonly string[];

  // The last notice of a count, or null before the first.
  readonly noticeID: string | null;
}

export async function readTellState(tx: ReadTx<NotificationsScope>): Promise<TellState> {
  const browsers = await tx.db
    .selectFrom('notifications_browsers')
    .select('browser_id')
    .orderBy('browser_id')
    .execute();

  const notice = await tx.db
    .selectFrom('notifications_notices')
    .select(['notice_id', 'level', 'covers', 'told_count', 'is_told_sure', 'is_alert_held'])
    .where('kind', '=', 'count')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const told =
    notice === undefined
      ? null
      : {
          level: notice.level,
          covers: parseCovers(notice.covers),
          pushes: await readPushStates(tx, notice.notice_id),
          isTold: notice.told_count !== null,
          isToldSure: notice.is_told_sure === 1,
          isAlertHeld: notice.is_alert_held === null ? null : notice.is_alert_held === 1,
        };

  return {
    ...pickNoticeState(told),
    browserIDs: browsers.map((browser) => browser.browser_id),
    noticeID: notice?.notice_id ?? null,
    ...(await readToldCount(tx)),
  };
}

async function readPushStates(tx: ReadTx<NotificationsScope>, noticeID: string) {
  const pushes = await tx.db
    .selectFrom('notifications_pushes')
    .select('state')
    .where('notice_id', '=', noticeID)
    .execute();

  return pushes.map((push) => push.state);
}
