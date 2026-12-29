import type { ReadTx } from '@heynixie/kernel';
import { pickNoticeState } from '../decide/pick-notice-state.ts';
import type { NoticeState } from '../decide/pick-notice-state.ts';
import type { CoveredItem, NotificationsScope } from '../types.ts';
import { parseCovers } from './parse-notification-event.ts';
import { readToldCount } from './read-told-count.ts';

export interface TellState extends NoticeState {
  readonly browserIDs: readonly string[];

  // The last notice of a count, or null before the first.
  readonly noticeID: string | null;
  readonly toldCount: number;
  readonly delivered: readonly (readonly CoveredItem[])[];
}

export async function readTellState(tx: ReadTx<NotificationsScope>): Promise<TellState> {
  const browsers = await tx.db
    .selectFrom('notifications_browsers as browser')
    .select((eb) => {
      const counts = eb
        .selectFrom('notifications_pushes as push')
        .innerJoin('notifications_notices as notice', 'notice.notice_id', 'push.notice_id')
        .whereRef('push.browser_id', '=', 'browser.browser_id')
        .where('notice.kind', '=', 'count')
        .orderBy('push.notice_seq', 'desc')
        .limit(1);

      return [
        'browser.browser_id',
        counts.select('push.state').as('latest_state'),
        counts
          .where('push.state', 'in', ['sent', 'failed'])
          .select('notice.covers')
          .as('latest_settled_covers'),
      ];
    })
    .orderBy('browser_id')
    .execute();

  const notice = await tx.db
    .selectFrom('notifications_notices')
    .select(['notice_id', 'level', 'covers', 'told_count', 'is_alert_held'])
    .where('kind', '=', 'count')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const told =
    notice === undefined
      ? null
      : {
          level: notice.level,
          covers: parseCovers(notice.covers).planned,
          pushes: await readPushStates(tx, notice.notice_id),
          isTold: notice.told_count !== null,
          isAlertHeld: notice.is_alert_held === null ? null : notice.is_alert_held === 1,
        };

  return {
    ...pickNoticeState(told),
    browserIDs: browsers.map((browser) => browser.browser_id),
    noticeID: notice?.notice_id ?? null,
    toldCount: await readToldCount(tx),
    delivered: browsers.flatMap((browser) => {
      if (
        browser.latest_settled_covers === null ||
        browser.latest_state === 'asked' ||
        browser.latest_state === 'off' ||
        browser.latest_state === 'gone' ||
        browser.latest_state === 'refused'
      ) {
        return [];
      }

      const covers = parseCovers(browser.latest_settled_covers).delivered[browser.browser_id];

      return covers === undefined ? [] : [covers];
    }),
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
