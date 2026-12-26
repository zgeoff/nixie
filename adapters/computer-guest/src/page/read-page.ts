import type { GuestPage } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import { ACTION_LIMIT_MS } from '../browser/constants.ts';
import { probeCardHeld } from '../browser/probe-card-held.ts';
import type { Tab } from '../browser/types.ts';
import { buildPageText } from './build-page-text.ts';
import { isBrowserPage } from './is-browser-page.ts';
import { joinFrames } from './join-frames.ts';
import { pickFieldRoles } from './pick-field-roles.ts';
import { readChallenge } from './read-challenge.ts';
import { readFrameFields } from './read-frame-fields.ts';
import { readPageAnswer } from './read-page-answer.ts';
import { readSnapshot } from './read-snapshot.ts';
import { readTotal } from './read-total.ts';
import { takePicture } from './take-picture.ts';
import { watchFrameOrigins } from './watch-frame-origins.ts';

export interface PageAsk {
  readonly withPicture: boolean;

  // the origins whose frames are left out, each with the frames inside it
  readonly withheld?: readonly string[];
}

const READ_ATTEMPTS = 4;

// The page that a tab shows, with its controls named afresh. A page that the tab leaves while it is
// read is read again as the next one. Null when the tab shows no page that can be read.
export async function readPage(tab: Tab, ask: PageAsk): Promise<GuestPage | null> {
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    const documents = tab.documents;

    const read = await toSettledResult(readDocument(tab, ask));

    if (tab.page.isClosed()) {
      return null;
    }

    if (read.status === 'fulfilled' && documents === tab.documents) {
      return read.value;
    }

    await toSettledResult(
      tab.page.waitForLoadState('domcontentloaded', { timeout: ACTION_LIMIT_MS }),
    );
  }

  return null;
}

async function readDocument(tab: Tab, ask: PageAsk): Promise<GuestPage | null> {
  const watch = watchFrameOrigins(tab.page, { countsPage: false });

  const read = await toSettledResult(readShownPage(tab, ask));

  // the page may have changed its frames until its picture was taken
  const frames = await watch.end();

  if (read.status === 'rejected') {
    throw read.reason;
  }

  return read.value === null ? null : { ...read.value, frames };
}

const TEXT_LIMIT = 1_000_000;

async function readShownPage(tab: Tab, ask: PageAsk): Promise<Omit<GuestPage, 'frames'> | null> {
  const documents = tab.documents;
  const firstNew = tab.names.page === documents ? tab.names.next : 1;

  const snapshot = await readSnapshot(tab.page, { firstNew, withheld: ask.withheld ?? [] });

  // a total may take the name after the last control's
  tab.names = { page: documents, next: snapshot.nextControl + 1 };

  const top = snapshot.snapshots[0] ?? null;

  if (top === null || top.address.startsWith('chrome-error:')) {
    return null;
  }

  const joined = joinFrames(snapshot.snapshots);

  // a frame that gave no words is not asked again, because each wait for a busy one takes seconds
  const busy = new Set(snapshot.frames.filter((_, index) => snapshot.snapshots[index] === null));

  const fields = await readFrameFields(snapshot.frames.filter((frame) => !busy.has(frame)));
  const total = await readTotal(tab.page.mainFrame(), `E${String(snapshot.nextControl)}`);
  const challenge = await readChallenge(tab.page, busy);
  const answer = await readPageAnswer(tab.page, tab.response);

  const isPictured = ask.withPicture && !isBrowserPage(top.address) && !(await probeCardHeld(tab));

  return {
    tab: tab.id,
    page: tab.documents,
    address: top.address,
    status: answer.status,
    title: top.title,
    text: buildPageText(joined.text, TEXT_LIMIT),
    controls: joined.controls,
    fields: pickFieldRoles(fields),
    total,
    challenge,
    blocked: answer.blocked,
    picture: isPictured ? await takePicture(tab.page) : null,
  };
}
