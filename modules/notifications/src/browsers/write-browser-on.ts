import type { WriteTx } from '@heynixie/kernel';
import { BROWSER_SUBJECT_TYPE, NOTICE_SUBJECT_TYPE } from '../constants.ts';
import { markItems } from '../decide/mark-items.ts';
import { readSources } from '../decide/read-sources.ts';
import { readRegistration } from '../state/read-registration.ts';
import { toStoredCovers } from '../state/to-stored-covers.ts';
import type {
  BrowserRow,
  NotificationsOptions,
  NotificationsScope,
  Registration,
} from '../types.ts';
import { writeBrowserOff } from './write-browser-off.ts';

interface AskedBrowser {
  readonly sessionID: string;
  readonly registration: Registration;
}

// Keeps the session's registration. The same one again keeps the browser as it is, and another takes the
// place of every older one of the session or of the endpoint.
export async function writeBrowserOn(
  tx: WriteTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'sources'>,
  asked: AskedBrowser,
): Promise<void> {
  const browsers = await readBrowsers(tx);

  const same = browsers.find(
    (one) => one.row.session_id === asked.sessionID && isSame(one.registration, asked.registration),
  );

  if (same !== undefined) {
    await tx.append({
      kind: 'notifications.registered-again',
      subject: { type: BROWSER_SUBJECT_TYPE, id: same.row.browser_id },
    });

    return;
  }

  for (const one of browsers) {
    if (
      one.row.session_id === asked.sessionID ||
      one.registration?.endpoint === asked.registration.endpoint
    ) {
      await writeBrowserOff(tx, one.row.browser_id, 'replaced');
    }
  }

  if (browsers.length === 0) {
    await writeWaitingCovered(tx, options);
  }

  await tx.append({
    kind: 'notifications.turned-on',
    subject: tx.newSubject(BROWSER_SUBJECT_TYPE),
    clear: { sessionID: asked.sessionID },
    payload: { ...asked.registration },
    copies: [],
  });
}

interface KeptBrowser {
  readonly row: BrowserRow;
  readonly registration: Registration | null;
}

async function readBrowsers(tx: WriteTx<NotificationsScope>): Promise<readonly KeptBrowser[]> {
  const rows = await tx.db.selectFrom('notifications_browsers').selectAll().execute();

  const browsers: KeptBrowser[] = [];

  for (const row of rows) {
    browsers.push({ row, registration: await readRegistration(tx, row) });
  }

  return browsers;
}

function isSame(kept: Registration | null, asked: Registration): boolean {
  return (
    kept !== null &&
    kept.endpoint === asked.endpoint &&
    kept.p256dh === asked.p256dh &&
    kept.auth === asked.auth
  );
}

// Takes what waits as told before the first browser is on, so it doesn't buzz for old cards.
async function writeWaitingCovered(
  tx: WriteTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'sources'>,
): Promise<void> {
  const read = await readSources(tx.wired, options.sources);

  await tx.append({
    kind: 'notifications.decided',
    subject: tx.newSubject(NOTICE_SUBJECT_TYPE),
    clear: {
      level: 'silent',
      isUrgent: false,
      count: read.items.length,
      covers: toStoredCovers(markItems(read.items, [])),
      browserIDs: [],
    },
  });
}
