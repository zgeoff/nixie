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

  const reply = await settleByAbort(
    () => goTab(tab, { address, withPicture: request.withPicture }),
    signal,
    buildStop('failed'),
  );

  if (reply.kind !== 'page') {
    await closePage(state, page);
  }

  return reply;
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
