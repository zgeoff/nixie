import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import { checkTab, readTabAsk, readTabHosts } from './read-tab-ask.ts';

const input = z.strictObject({ tabID: browserInput.tabID });

const DESCRIPTION =
  "Loads the page of an open tab again from its site, and returns a view of it. Use it when the site may have changed the page, such as an order's status. To see the tab without loading it again, use computer_browser_read.";

export function buildBrowserReload(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch'],
    opens: 'last',
    whileHeld: 'refused',
    check: (asked, tx) => checkTab(tx, asked.tabID),
    reach: async (asked, tx) => ({
      hosts: await readTabHosts(tx, asked.tabID),
      changesData: false,
    }),
    describe: (asked) => ({
      sentence: `Load the page in tab ${asked.tabID} of the computer's browser again`,
      fields: [],
    }),
    readAsk: (context, asked) =>
      readTabAsk(plan, context, asked.tabID, {
        kind: 'reload',
        tab: asked.tabID,
        withPicture: true,
      }),
  });
}
