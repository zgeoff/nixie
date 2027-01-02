import { defineFeature } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { writeBrowserOff } from './browsers/write-browser-off.ts';
import { NOTICE_SUBJECT_TYPE } from './constants.ts';
import { buildChangeSettings } from './operations/build-change-settings.ts';
import { buildPush } from './operations/build-push.ts';
import { buildRead } from './operations/build-read.ts';
import { buildSend } from './operations/build-send.ts';
import { buildTurnOff } from './operations/build-turn-off.ts';
import { buildTurnOn } from './operations/build-turn-on.ts';
import { buildRingPayload } from './push/build-ring-payload.ts';
import { writeMessage } from './push/write-message.ts';
import { NOTIFICATIONS_MIGRATIONS } from './schema/notifications-migrations.ts';
import { notificationsSettings } from './settings/notifications-settings.ts';
import { readQuietEndMs } from './settings/read-quiet-end-ms.ts';
import { NOTIFICATIONS_PROJECTION } from './state/notifications-projection.ts';
import { readBrowser } from './state/read-browser.ts';
import type { Message, NotificationsOptions, NotificationsTables, Ring } from './types.ts';
import { createNotifier } from './worker/create-notifier.ts';

// It wakes on each change of what waits, so this is only how long a missed one can last.
const NOTIFY_EVERY_MS = 60 * 60_000;
const NOTIFY_BACK_OFF_MS = 30_000;

const OWN_SUBJECT_TYPES = [
  'notifications.browser',
  'notifications.notice',
  'notifications.settings',
];

// Tells each browser that you turned on what waits for you, and carries the messages that the
// assistant and the distribution send there. It knows no other feature: the distribution lists the
// sources of what can wait.
export function createNotifications(options: NotificationsOptions) {
  const kit = defineFeature<NotificationsTables>()({
    name: 'notifications',
    subjects: {
      settings: { shortIDPrefix: 'nst', forget: 'plain' },
      keys: { shortIDPrefix: 'nky', forget: 'never' },
      browser: { shortIDPrefix: 'nbr', forget: 'never' },
      notice: { shortIDPrefix: 'ntc', forget: 'never' },
    },
    migrations: NOTIFICATIONS_MIGRATIONS,
    uses: { pushKeys: secrets.use({ type: 'push-key' }) },
  });

  const notifier = createNotifier(kit, options);
  const sourceTypes = options.sources.flatMap((source) => source.wakesOn);

  const feature = kit.feature({
    about: 'send a notice, read notification settings and change quiet hours.',
    operations: {
      'notifications.read': kit.operation(buildRead(options)),
      'notifications.turn-on': kit.operation(buildTurnOn(options)),
      'notifications.turn-off': kit.operation(buildTurnOff(options)),
      'notifications.change-settings': kit.operation(buildChangeSettings()),
      'notifications.push': buildPush(kit, options),
      'notifications.send': kit.operation(buildSend(options)),
    },
    projections: [
      kit.projection(notificationsSettings.projection),
      kit.projection(NOTIFICATIONS_PROJECTION),
    ],
    workers: [
      kit.worker({
        name: 'notify',
        everyMs: NOTIFY_EVERY_MS,
        backOffMs: NOTIFY_BACK_OFF_MS,

        // A paused nixie still tells you what waits.
        runsWhileHeld: true,
        wakesOn: {
          subjectTypes: [...new Set([...OWN_SUBJECT_TYPES, ...sourceTypes])],
        },
        work: notifier.runRound,
      }),
    ],
  });

  return {
    feature,

    // Says that what waits changed, for a source that names no subject type to wake on, such as one of a
    // feature that a distribution may leave out.
    noteWaitingChanged: kit.port(async (tx): Promise<void> => {
      await tx.append({
        kind: 'notifications.waiting-changed',
        subject: tx.newSubject('notifications.notice'),
      });
    }),

    // Forgets the browser of a session that ends, in the same commit.
    handleSessionEnd: kit.port(async (tx, sessionID: string): Promise<void> => {
      const browser = await readBrowser(tx, 'session_id', sessionID);

      if (browser !== null) {
        await writeBrowserOff(tx, browser.browser_id, 'session-ended');
      }
    }),

    // How many browsers a ring would go to.
    countRingable: kit.readPort(async (tx): Promise<number> => {
      const browsers = await tx.db
        .selectFrom('notifications_browsers')
        .select('browser_id')
        .execute();

      return browsers.length;
    }),

    // Sends the words to every browser that is on, in the caller's commit, and returns how many
    // there are.
    notify: kit.port((tx, message: Message) => writeMessage(tx, message)),

    // Rings every browser that is on, for the commit that starts the call.
    ring: kit.port(async (tx, ring: Ring): Promise<void> => {
      // A link that leaves nixie fails the commit that starts the call, long before a tap.
      if (options.origin !== null) {
        buildRingPayload(ring.link, options.origin);
      }

      const browsers = await tx.db
        .selectFrom('notifications_browsers')
        .select('browser_id')
        .orderBy('browser_id')
        .execute();

      if (browsers.length === 0) {
        await options.calls?.onRung(tx.wired, { cause: ring.cause, reached: 0 });

        return;
      }

      await tx.append({
        kind: 'notifications.ring-asked',
        subject: tx.newSubject(NOTICE_SUBJECT_TYPE),
        clear: {
          link: ring.link,
          endsAtMs: ring.endsAtMs,
          cause: { type: ring.cause.type, id: ring.cause.id },
          browserIDs: browsers.map((browser) => browser.browser_id),
        },
      });
    }),

    // When the quiet hours that hold now end, or null outside them.
    readQuietEndMs: kit.readPort((tx) => readQuietEndMs(tx, options)),
  };
}
