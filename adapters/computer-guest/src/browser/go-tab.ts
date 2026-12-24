import { toSettledResult } from '@zgeoff/std';
import { readPage } from '../page/read-page.ts';
import { awaitSettledPage } from './await-settled-page.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { settleErrorPage } from './settle-error-page.ts';
import type { Tab } from './types.ts';

const LOAD_LIMIT_MS = 30_000;

// a page that fetches its content after it loads, as a search page does, has none before
const QUIET_LIMIT_MS = 3000;

export interface TabTrip {
  // null loads the page again
  readonly address: string | null;
  readonly withPicture: boolean;
}

// Sends a tab to an address and reads the page it brings. A page that is slow to finish is read as
// it stands.
export async function goTab(tab: Tab, trip: TabTrip): Promise<TabReply> {
  tab.response = null;

  // an earlier refusal says nothing about this load
  tab.gate.takeRefusal(tab.frameID);

  const options = { timeout: LOAD_LIMIT_MS, waitUntil: 'commit' } as const;

  const trying =
    trip.address === null ? tab.page.reload(options) : tab.page.goto(trip.address, options);

  const went = await toSettledResult(trying);

  if (went.status === 'rejected') {
    return stopTrip(tab, went.reason);
  }

  await awaitSettledPage(tab, QUIET_LIMIT_MS);

  return readTabReply(tab, { withPicture: trip.withPicture, hasActed: false });
}

async function stopTrip(tab: Tab, reason: unknown): Promise<TabReply> {
  if (tab.page.isClosed()) {
    return buildStop('gone');
  }

  if (reason instanceof Error && reason.message.includes('net::ERR_')) {
    await settleErrorPage(tab);
  }

  return buildStop(tab.gate.takeRefusal(tab.frameID) ?? 'unreachable');
}

export interface ReadFacts {
  readonly withPicture: boolean;

  // whether the ask did something on the page before it read it
  readonly hasActed: boolean;

  // for a scroll, whether it reached the end
  readonly isAtEnd?: boolean;
}

// The page that a tab shows, or why it shows none.
export async function readTabReply(tab: Tab, facts: ReadFacts): Promise<TabReply> {
  const stopped = { mayHaveActed: facts.hasActed };
  const refusal = tab.gate.takeRefusal(tab.frameID);

  if (refusal !== null) {
    await settleErrorPage(tab);

    return buildStop(refusal, stopped);
  }

  const page = await readPage(tab, facts.withPicture);

  if (page !== null) {
    return { kind: 'page', page, isAtEnd: facts.isAtEnd ?? null };
  }

  if (tab.page.isClosed()) {
    return buildStop('gone', stopped);
  }

  const reason = tab.page.url().startsWith('chrome-error:') ? 'unreachable' : 'failed';

  return buildStop(reason, stopped);
}
