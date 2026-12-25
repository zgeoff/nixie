import type { WriteTx } from '@heynixie/kernel';
import { BROWSER_SUBJECT_TYPE, NOTICE_SUBJECT_TYPE } from '../constants.ts';
import { markItems } from '../decide/mark-items.ts';
import { readSources } from '../decide/read-sources.ts';
import { readRegistration } from '../state/read-registration.ts';
import { toStoredCovers } from '../state/to-stored-covers.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';
import { pickBrowserChange } from './pick-browser-change.ts';
import type { AskedBrowser, KeptBrowser } from './pick-browser-change.ts';
import { writeBrowserOff } from './write-browser-off.ts';

export async function writeBrowserOn(
  tx: WriteTx<NotificationsScope>,
  options: Pick<NotificationsOptions, 'sources'>,
  asked: AskedBrowser,
): Promise<void> {
  const kept = await readBrowsers(tx);

  const change = pickBrowserChange(kept, asked);

  if (change.kind === 'same') {
    await tx.append({
      kind: 'notifications.registered-again',
      subject: { type: BROWSER_SUBJECT_TYPE, id: change.browserID },
    });

    return;
  }

  for (const browserID of change.replaces) {
    await writeBrowserOff(tx, browserID, 'replaced');
  }

  if (change.isFirst) {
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

async function readBrowsers(tx: WriteTx<NotificationsScope>): Promise<readonly KeptBrowser[]> {
  const rows = await tx.db.selectFrom('notifications_browsers').selectAll().execute();

  const browsers: KeptBrowser[] = [];

  for (const row of rows) {
    browsers.push({
      browserID: row.browser_id,
      sessionID: row.session_id,
      registration: await readRegistration(tx, row),
    });
  }

  return browsers;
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
