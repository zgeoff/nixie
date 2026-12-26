import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { NOTIFICATIONS_MIGRATIONS } from '../schema/notifications-migrations.ts';
import { readDeliveryState } from '../test-utils/read-delivery-state.ts';
import type { NotificationsTables } from '../types.ts';
import { NOTIFICATIONS_PROJECTION } from './notifications-projection.ts';

function setupTest() {
  return createProjectionStore<
    NotificationsTables,
    {
      readonly delivery: Awaited<ReturnType<typeof readDeliveryState>>;
      readonly browsers: readonly unknown[];
      readonly notices: readonly unknown[];
      readonly pushes: readonly unknown[];
    }
  >({
    owner: buildOwner<NotificationsTables>('notifications', NOTIFICATIONS_MIGRATIONS),
    projection: NOTIFICATIONS_PROJECTION,
    readRows: async (db) => [
      {
        delivery: await readDeliveryState(db),
        browsers: await db
          .selectFrom('notifications_browsers')
          .select(['browser_id', 'session_id', 'registrations'])
          .orderBy('browser_id')
          .execute(),
        notices: await db
          .selectFrom('notifications_notices')
          .select(['notice_id', 'told_count', 'is_alert_held'])
          .orderBy('seq')
          .execute(),
        pushes: await db
          .selectFrom('notifications_pushes')
          .select(['browser_id', 'state'])
          .orderBy('browser_id')
          .execute(),
      },
    ],
  });
}

test('it builds the same rows live and after a rebuild, without the browser that was forgotten', async () => {
  const store = await setupTest();

  const phone = { type: 'notifications.browser', id: 'phone' };
  const desk = { type: 'notifications.browser', id: 'desk' };
  const notice = { type: 'notifications.notice', id: 'n1' };

  await store.append(
    {
      kind: 'notifications.turned-on',
      subject: phone,
      clear: { sessionID: 'ses-1' },
      payload: { endpoint: 'https://push.example.test/1' },
    },
    10,
  );

  await store.append(
    {
      kind: 'notifications.turned-on',
      subject: desk,
      clear: { sessionID: 'ses-2' },
      payload: { endpoint: 'https://push.example.test/2' },
    },
    11,
  );

  await store.append({ kind: 'notifications.registered-again', subject: phone }, 12);

  await store.append(
    {
      kind: 'notifications.decided',
      subject: notice,
      clear: {
        level: 'alert',
        isUrgent: false,
        count: 2,
        covers: [{ type: 'garden.bed', id: 'a', sinceMs: 5, isNew: true }],
        browserIDs: ['desk', 'phone'],
      },
    },
    13,
  );

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: notice,
      clear: { browserID: 'phone', outcome: 'sent', toldCount: 2 },
    },
    14,
  );

  await store.append({ kind: 'notifications.held', subject: notice, clear: { sinceMs: 14 } }, 14);

  await store.append(
    { kind: 'notifications.turned-off', subject: desk, clear: { why: 'gone' } },
    15,
  );

  await store.erase({ subject: desk });

  const rows = [
    {
      delivery: {
        pushes: [{ state: 'asked' }, { state: 'sent' }],
        isAlertHeld: true,
      } satisfies Awaited<ReturnType<typeof readDeliveryState>>,
      browsers: [{ browser_id: 'phone', session_id: 'ses-1', registrations: 2 }],
      notices: [{ notice_id: 'n1', told_count: 2, is_alert_held: 1 }],
      pushes: [
        { browser_id: 'desk', state: 'asked' },
        { browser_id: 'phone', state: 'sent' },
      ],
    },
  ];

  const built = await store.readLiveAndRebuilt();

  expect(built).toStrictEqual({ live: rows, rebuilt: rows });
});
