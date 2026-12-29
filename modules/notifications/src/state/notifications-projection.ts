import type { Projection } from '@heynixie/kernel';
import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { BROWSER_SUBJECT_TYPE } from '../constants.ts';
import type { NotificationsTables } from '../types.ts';
import {
  NOTIFICATION_KINDS,
  parseCovers,
  parseNotificationEvent,
} from './parse-notification-event.ts';
import type { NotificationClear } from './parse-notification-event.ts';

export const NOTIFICATIONS_PROJECTION: Projection<NotificationsTables> = {
  name: 'notifications',
  version: 2,
  kinds: NOTIFICATION_KINDS,
  reset: async (db) => {
    await db.deleteFrom('notifications_keys').execute();
    await db.deleteFrom('notifications_browsers').execute();
    await db.deleteFrom('notifications_notices').execute();
    await db.deleteFrom('notifications_pushes').execute();
  },
  apply: (db, event) => applyEvent(db, event),

  forget: async (db, event) => {
    if (event.subject.type === BROWSER_SUBJECT_TYPE) {
      await removeBrowser(db, event.subject.id);
    }
  },
};

type Db = Transaction<NotificationsTables>;

type ProjectedEvent = Parameters<Projection<NotificationsTables>['apply']>[1];

const EMPTY_COVERS = JSON.stringify({ planned: [], delivered: {} });

async function applyEvent(db: Db, event: ProjectedEvent): Promise<void> {
  const subjectID = event.subject.id;

  await match(parseNotificationEvent(event.kind, event.clear))
    .with({ kind: 'notifications.keys-made' }, async (made) => {
      await db
        .insertInto('notifications_keys')
        .values({
          subject_id: subjectID,
          key_ref: made.clear.keyRef,
          public_key: made.clear.publicKey,
        })
        .execute();
    })
    .with({ kind: 'notifications.turned-on' }, async (on) => {
      await db
        .insertInto('notifications_browsers')
        .values({
          browser_id: subjectID,
          session_id: on.clear.sessionID,
          event_id: event.eventID,
          registrations: 1,
        })
        .execute();
    })
    .with({ kind: 'notifications.registered-again' }, async () => {
      await db
        .updateTable('notifications_browsers')
        .set((eb) => ({ registrations: eb('registrations', '+', 1) }))
        .where('browser_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'notifications.turned-off' }, () => removeBrowser(db, subjectID))
    .with({ kind: 'notifications.decided' }, async (decided) => {
      await db
        .insertInto('notifications_notices')
        .values({
          notice_id: subjectID,
          seq: event.seq,
          kind: 'count',
          level: decided.clear.level,
          is_urgent: decided.clear.isUrgent ? 1 : 0,
          count: decided.clear.count,

          // Before the first browser is on, no browser shows a count.
          told_count: decided.clear.browserIDs.length === 0 ? 0 : null,
          is_alert_held: null,
          covers: JSON.stringify({ planned: decided.clear.covers, delivered: {} }),
          link: null,
          ends_at_ms: null,
          cause_type: null,
          cause_id: null,
          event_id: null,
        })
        .execute();

      await insertPushes(db, event, decided.clear.browserIDs);
    })
    .with({ kind: 'notifications.message-asked' }, async (message) => {
      await db
        .insertInto('notifications_notices')
        .values({
          notice_id: subjectID,
          seq: event.seq,
          kind: 'message',
          level: 'alert',
          is_urgent: message.clear.isUrgent ? 1 : 0,
          count: 0,
          told_count: null,
          is_alert_held: null,
          covers: EMPTY_COVERS,
          link: message.clear.link,
          ends_at_ms: null,
          cause_type: null,
          cause_id: null,
          event_id: event.eventID,
        })
        .execute();

      await insertPushes(db, event, message.clear.browserIDs);
    })
    .with({ kind: 'notifications.held' }, async (held) => {
      await db
        .updateTable('notifications_notices')
        .set({ is_alert_held: held.clear.sinceMs === null ? 0 : 1 })
        .where('notice_id', '=', subjectID)
        .execute();
    })
    .with({ kind: 'notifications.ring-asked' }, async (ring) => {
      await db
        .insertInto('notifications_notices')
        .values({
          notice_id: subjectID,
          seq: event.seq,
          kind: 'ring',
          level: 'alert',
          is_urgent: 1,
          count: 0,
          told_count: null,
          is_alert_held: null,
          covers: EMPTY_COVERS,
          link: ring.clear.link,
          ends_at_ms: ring.clear.endsAtMs,
          cause_type: ring.clear.cause.type,
          cause_id: ring.clear.cause.id,
          event_id: null,
        })
        .execute();

      await insertPushes(db, event, ring.clear.browserIDs);
    })
    .with({ kind: 'notifications.message-deferred' }, async (deferred) => {
      await db
        .updateTable('notifications_pushes')
        .set({ resume_id: event.eventID, tries_left: deferred.clear.triesLeft })
        .where('notice_id', '=', subjectID)
        .where('browser_id', '=', deferred.clear.browserID)
        .execute();
    })
    .with({ kind: 'notifications.pushed' }, async (pushed) => {
      await db
        .updateTable('notifications_pushes')
        .set({ state: pushed.clear.outcome })
        .where('notice_id', '=', subjectID)
        .where('browser_id', '=', pushed.clear.browserID)
        .execute();

      if (pushed.clear.toldCount !== null) {
        const covers = await readDeliveredCovers(db, subjectID, pushed.clear);

        await db
          .updateTable('notifications_notices')
          .set({
            told_count: pushed.clear.toldCount,
            ...(covers === null ? {} : { covers }),
          })
          .where('notice_id', '=', subjectID)
          .execute();
      }
    })
    .exhaustive();
}

async function removeBrowser(db: Db, browserID: string): Promise<void> {
  await db.deleteFrom('notifications_browsers').where('browser_id', '=', browserID).execute();
}

async function insertPushes(
  db: Db,
  event: ProjectedEvent,
  browserIDs: readonly string[],
): Promise<void> {
  for (const browserID of browserIDs) {
    await db
      .insertInto('notifications_pushes')
      .values({
        notice_id: event.subject.id,
        browser_id: browserID,
        notice_seq: event.seq,
        state: 'asked',
        resume_id: null,
        tries_left: null,
      })
      .execute();
  }
}

async function readDeliveredCovers(
  db: Db,
  noticeID: string,
  pushed: Extract<NotificationClear, { kind: 'notifications.pushed' }>['clear'],
): Promise<string | null> {
  if (pushed.covers === undefined) {
    return null;
  }

  const notice = await db
    .selectFrom('notifications_notices')
    .select('covers')
    .where('notice_id', '=', noticeID)
    .executeTakeFirstOrThrow();

  const covers = parseCovers(notice.covers);

  return JSON.stringify({
    ...covers,
    delivered: { ...covers.delivered, [pushed.browserID]: pushed.covers },
  });
}
