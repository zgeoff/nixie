import { toSettledResult } from '@zgeoff/std';
import type { PageAsk } from '../page/read-page.ts';
import { readPage } from '../page/read-page.ts';
import { awaitSettledPage } from './await-settled-page.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import type { RunAct } from './settle-by-abort.ts';
import { settleErrorPage } from './settle-error-page.ts';
import type { Tab } from './types.ts';

// a page that fetches its content after it loads, as a search page does, has none before
const QUIET_LIMIT_MS = 3000;

export interface TabTrip {
  // null loads the page again
  readonly address: string | null;
  readonly withPicture: boolean;
}

interface Opening {
  readonly runAct: RunAct;
  readonly signal: AbortSignal;
  readonly stop: TabReply;
}

// Sends a tab to an address and reads the page it brings. A page that is slow to finish is read as
// it stands.
export async function goTab(tab: Tab, trip: TabTrip, opening?: Opening): Promise<TabReply> {
  if (opening?.signal.aborted === true) {
    return opening.stop;
  }

  tab.response = null;

  // an earlier refusal says nothing about this load
  tab.gate.takeRefusal(tab.frameID);

  const went = await toSettledResult(loadPage(tab, trip.address));

  if (went.status === 'rejected') {
    return stopTrip(tab, went.reason);
  }

  await awaitSettledPage(tab, QUIET_LIMIT_MS, opening?.signal);

  // Reading assigns control names in the document. Keep the guest turn until it finishes.
  const read = () => readTabReply(tab, { withPicture: trip.withPicture, hasActed: false });

  if (opening === undefined) {
    return read();
  }

  const reply = await opening.runAct(read);

  return reply === 'given-up' ? opening.stop : reply;
}

const LOAD_OPTIONS = { timeout: 30_000, waitUntil: 'commit' } as const;

async function loadPage(tab: Tab, address: string | null): Promise<void> {
  await (address === null ? reloadPage(tab) : tab.page.goto(address, LOAD_OPTIONS));
}

// Chromium sends the form again when it reloads a page that a form brought, which could order or pay
// twice. The gate keeps that request in, and the page's address is then loaded as a link would.
async function reloadPage(tab: Tab): Promise<void> {
  const address = tab.page.url();
  const hold = tab.gate.holdForms(tab.frameID);

  try {
    await tab.page.reload(LOAD_OPTIONS);
  } catch (error) {
    if (!hold.hasKept()) {
      throw error;
    }
  } finally {
    hold.release();
  }

  if (hold.hasKept()) {
    await settleErrorPage(tab);

    await tab.page.goto(address, LOAD_OPTIONS);
  }
}

async function stopTrip(tab: Tab, reason: unknown): Promise<TabReply> {
  if (tab.page.isClosed()) {
    return buildStop('gone');
  }

  if (reason instanceof Error && reason.message.includes('net::ERR_')) {
    await settleErrorPage(tab);
  }

  const refusal = tab.gate.takeRefusal(tab.frameID);

  return refusal === null
    ? buildStop('unreachable', { error: findLoadError(reason) })
    : buildStop(refusal);
}

// The browser's own name for the failure, which stands at the start of the message. The rest can hold
// the address, with a login or a key in it, so none of it goes out.
const LOAD_ERROR = /(?<=^(?:[\w.]+: )?)(?:net::ERR_[A-Z0-9_]+|Timeout \d+ms exceeded)/u;

function findLoadError(reason: unknown): string | null {
  return reason instanceof Error ? (LOAD_ERROR.exec(reason.message)?.[0] ?? null) : null;
}

export interface ReadFacts extends PageAsk {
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

  const page = await readPage(tab, facts);

  if (page !== null) {
    return { kind: 'page', page, isAtEnd: facts.isAtEnd ?? null };
  }

  if (tab.page.isClosed()) {
    return buildStop('gone', stopped);
  }

  const reason = tab.page.url().startsWith('chrome-error:') ? 'unreachable' : 'failed';

  return buildStop(reason, stopped);
}
