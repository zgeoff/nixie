import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import { createPage } from './create-page';
import { goTab } from './go-tab';
import { makeTab } from './make-tab';
import { readTabPage } from './read-tab-page';
import type { BrowserState } from './types';

const tabLimit = 5;

// Opens a page in a new tab and reads it as a snapshot. The navigation passes the browser's route
// first, which asks the server to scan each hop.
export async function openTab(
  state: BrowserState,
  request: Extract<ComputerRequest, { op: 'open' }>,
): Promise<ComputerReply> {
  if (state.tabs.size >= tabLimit) {
    return { kind: 'failed', ok: false, reason: 'tab_limit' };
  }

  const page = await createPage(state);

  state.counter += 1;

  const id = `t${String(state.counter)}`;
  const tab = makeTab(page);

  state.tabs.set(id, tab);

  page.on('close', () => {
    state.tabs.delete(id);
  });

  const went = await goTab(tab, (options) => page.goto(request.url, options), request.limits);

  const reply =
    went.kind === 'failed'
      ? went.reply
      : await readTabPage(id, tab, {
          mode: 'snapshot',
          textBytes: request.limits.textBytes * 3,
          isDiskNew: state.isDiskNew,
          landing: went.landing,
        });

  if (reply.kind === 'failed') {
    state.tabs.delete(id);

    await page.close();
  } else {
    state.isDiskNew = false;
  }

  return reply;
}
