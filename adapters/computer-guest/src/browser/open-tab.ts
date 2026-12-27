import type { Page } from 'playwright-core';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { closePage } from './close-page.ts';
import { createPage } from './create-page.ts';
import { createTab } from './create-tab.ts';
import { goTab } from './go-tab.ts';
import { parseWebAddress } from './parse-web-address.ts';
import { settleByAbort } from './settle-by-abort.ts';
import type { BrowserState } from './types.ts';

const TAB_LIMIT = 5;

export interface OpenRequest {
  readonly url: string;
  readonly withPicture: boolean;
}

// Opens an address in a new tab and reads the page it brings. A tab whose page never came closes.
export async function openTab(
  state: BrowserState,
  request: OpenRequest,
  signal: AbortSignal,
): Promise<TabReply> {
  const address = parseWebAddress(request.url);

  if (address === null) {
    return buildStop('failed');
  }

  if (state.tabs.size >= TAB_LIMIT) {
    return buildStop('too-many-tabs');
  }

  const page = await openPage(state);
  const tab = await createTab(state, page);

  const interrupted = buildStop('failed');

  const reply = await settleByAbort(
    (runAct) =>
      goTab(
        tab,
        { address, withPicture: request.withPicture },
        { signal, stop: interrupted, runAct },
      ),
    signal,
    interrupted,
  );

  // A redirect still needs the host's ruling. Keep only the requested document,
  // with no navigation left that could land after the person takes over.
  const keep =
    (reply === interrupted || reply.kind === 'page') &&
    signal.reason === 'take-over' &&
    tab.response !== null &&
    page.url() === address &&
    tab.documents === 1 &&
    tab.loadsStarted === 1 &&
    tab.gate.takeRefusal(tab.frameID) === null;

  if ((reply.kind !== 'page' || signal.aborted) && !keep) {
    await closePage(state, page);

    return reply.kind === 'page' ? interrupted : reply;
  }

  return keep && reply === interrupted ? buildStop('failed', { mayHaveActed: true }) : reply;
}

// A browser starts with one blank page, which the first tab takes, so that no person finds an empty
// tab beside it.
async function openPage(state: BrowserState): Promise<Page> {
  const pages = state.context.pages();
  const [first] = pages;

  if (state.tabs.size === 0 && pages.length === 1 && first?.url() === 'about:blank') {
    await first.bringToFront();

    return first;
  }

  return createPage(state);
}
