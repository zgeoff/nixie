import type { ReadTx } from '@heynixie/kernel';
import { pickCovered } from '../decide/pick-covered.ts';
import type { BrowserCount } from '../decide/pick-plan.ts';
import { pickToldCount } from '../decide/pick-told-count.ts';
import type { CoveredItem, NotificationsScope } from '../types.ts';
import { parseCovers } from './parse-notification-event.ts';

export interface TellState {
  readonly browsers: readonly BrowserCount[];

  // What the last notice told you of.
  readonly covered: readonly CoveredItem[];
}

export async function readTellState(tx: ReadTx<NotificationsScope>): Promise<TellState> {
  const rows = await tx.db
    .selectFrom('notifications_browsers')
    .select(['browser_id', 'shown_count'])
    .orderBy('browser_id')
    .execute();

  const browsers: BrowserCount[] = [];

  for (const row of rows) {
    const last = await tx.db
      .selectFrom('notifications_pushes as push')
      .innerJoin('notifications_notices as notice', 'notice.notice_id', 'push.notice_id')
      .select(['push.state', 'notice.count'])
      .where('push.browser_id', '=', row.browser_id)
      .where('notice.kind', '=', 'count')
      .orderBy('push.notice_seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    const told = last === undefined ? null : { state: last.state, noticeCount: last.count };

    browsers.push({
      browserID: row.browser_id,
      shownCount: row.shown_count,
      toldCount: pickToldCount(told, row.shown_count),
    });
  }

  return { browsers, covered: await readCovered(tx) };
}

async function readCovered(tx: ReadTx<NotificationsScope>): Promise<readonly CoveredItem[]> {
  const notice = await tx.db
    .selectFrom('notifications_notices')
    .select(['notice_id', 'level', 'covers'])
    .where('kind', '=', 'count')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (notice === undefined) {
    return pickCovered(null);
  }

  const pushes = await tx.db
    .selectFrom('notifications_pushes')
    .select('state')
    .where('notice_id', '=', notice.notice_id)
    .execute();

  return pickCovered({
    level: notice.level,
    covers: parseCovers(notice.covers),
    pushes: pushes.map((push) => push.state),
  });
}
