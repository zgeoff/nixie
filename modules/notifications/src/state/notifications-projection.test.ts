import { expect, test } from 'bun:test';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import { NOTIFICATIONS_MIGRATIONS } from '../schema/notifications-migrations.ts';
import { readDeliveryState } from '../test-utils/read-delivery-state.ts';
import type { NotificationsTables } from '../types.ts';
import { NOTIFICATIONS_PROJECTION } from './notifications-projection.ts';
import { parseCovers } from './parse-notification-event.ts';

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
          .select(['notice_id', 'told_count', 'is_alert_held', 'covers'])
          .orderBy('seq')
          .execute()
          .then((notices) =>
            notices.map((notice) => ({ ...notice, covers: parseCovers(notice.covers) })),
          ),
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

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: notice,
      clear: {
        browserID: 'desk',
        outcome: 'sent',
        toldCount: 2,
        covers: [{ type: 'garden.bed', id: 'fern', sinceMs: 11, isNew: true }],
      },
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
        pushes: [{ state: 'sent' }, { state: 'sent' }],
        isAlertHeld: true,
      } satisfies Awaited<ReturnType<typeof readDeliveryState>>,
      browsers: [{ browser_id: 'phone', session_id: 'ses-1', registrations: 2 }],
      notices: [
        {
          notice_id: 'n1',
          told_count: 2,
          is_alert_held: 1,
          covers: {
            planned: [{ type: 'garden.bed', id: 'a', sinceMs: 5, isNew: true }],
            delivered: {},
          },
        },
      ],
      pushes: [
        { browser_id: 'desk', state: 'sent' },
        { browser_id: 'phone', state: 'sent' },
      ],
    },
  ];

  const built = await store.readLiveAndRebuilt();

  expect(built).toStrictEqual({ live: rows, rebuilt: rows });
});

test('it rebuilds late coverage until each browser has a later sent or failed count', async () => {
  const store = await setupTest();

  const notice = { type: 'notifications.notice', id: 'n1' };
  const replacement = { type: 'notifications.notice', id: 'n2' };
  const planned = [{ type: 'garden.bed', id: 'roses', sinceMs: 1, isNew: true }];
  const delivered = [{ type: 'garden.bed', id: 'fern', sinceMs: 5, isNew: true }];

  await store.append(
    {
      kind: 'notifications.turned-on',
      subject: { type: 'notifications.browser', id: 'phone' },
      clear: { sessionID: 'ses-1' },
    },
    8,
  );

  await store.append(
    {
      kind: 'notifications.turned-on',
      subject: { type: 'notifications.browser', id: 'desk' },
      clear: { sessionID: 'ses-2' },
    },
    9,
  );

  await store.append(
    {
      kind: 'notifications.decided',
      subject: notice,
      clear: {
        level: 'alert',
        isUrgent: false,
        count: 1,
        covers: planned,
        browserIDs: ['desk', 'phone'],
      },
    },
    10,
  );

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: notice,
      clear: { browserID: 'phone', outcome: 'sent', toldCount: 1, covers: delivered },
    },
    11,
  );

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: notice,
      clear: { browserID: 'desk', outcome: 'sent', toldCount: 1, covers: delivered },
    },
    12,
  );

  await store.append(
    {
      kind: 'notifications.decided',
      subject: replacement,
      clear: {
        level: 'silent',
        isUrgent: false,
        count: 1,
        covers: planned,
        browserIDs: ['desk', 'phone'],
      },
    },
    13,
  );

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: replacement,
      clear: { browserID: 'desk', outcome: 'nothing', toldCount: null },
    },
    14,
  );

  await store.append(
    {
      kind: 'notifications.pushed',
      subject: replacement,
      clear: { browserID: 'phone', outcome: 'failed', toldCount: null },
    },
    15,
  );

  const built = await store.readLiveAndRebuilt();

  const rows = [
    {
      delivery: {
        pushes: [{ state: 'sent' }, { state: 'sent' }, { state: 'nothing' }, { state: 'failed' }],
        isAlertHeld: false,
      } satisfies Awaited<ReturnType<typeof readDeliveryState>>,
      browsers: [
        { browser_id: 'desk', session_id: 'ses-2', registrations: 1 },
        { browser_id: 'phone', session_id: 'ses-1', registrations: 1 },
      ],
      notices: [
        {
          notice_id: 'n1',
          told_count: 1,
          is_alert_held: null,
          covers: { planned, delivered: { desk: delivered } },
        },
        {
          notice_id: 'n2',
          told_count: null,
          is_alert_held: null,
          covers: { planned, delivered: {} },
        },
      ],
      pushes: [
        { browser_id: 'desk', state: 'sent' },
        { browser_id: 'desk', state: 'nothing' },
        { browser_id: 'phone', state: 'sent' },
        { browser_id: 'phone', state: 'failed' },
      ],
    },
  ];

  expect(built).toStrictEqual({ live: rows, rebuilt: rows });
});
