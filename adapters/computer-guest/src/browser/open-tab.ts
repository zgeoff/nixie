import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { createTab } from './create-tab.ts';
import { goTab } from './go-tab.ts';
import { parseWebAddress } from './parse-web-address.ts';
import type { BrowserState } from './types.ts';

const TAB_LIMIT = 5;

export interface OpenRequest {
  readonly url: string;
  readonly withPicture: boolean;
}

// Opens an address in a new tab and reads the page it brings. A tab whose page never came closes.
export async function openTab(state: BrowserState, request: OpenRequest): Promise<TabReply> {
  const address = parseWebAddress(request.url);

  if (address === null) {
    return buildStop('failed');
  }

  if (state.tabs.size >= TAB_LIMIT) {
    return buildStop('too-many-tabs');
  }

  state.isOpening = true;

  const page = await state.context.newPage().finally(() => {
    state.isOpening = false;
  });

  const tab = await createTab(state, page);
  const reply = await goTab(tab, { address, withPicture: request.withPicture });

  if (reply.kind !== 'page') {
    await page.close();
  }

  return reply;
}
