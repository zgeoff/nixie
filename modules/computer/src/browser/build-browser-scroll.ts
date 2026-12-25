import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { SLEEP_NOTE, browserInput } from './browser-input.ts';
import { checkTab, readTabAsk, readTabHosts } from './read-tab-ask.ts';

const input = z.strictObject({
  tabID: browserInput.tabID,
  to: z
    .string()
    .min(1)
    .describe(
      "up or down for most of a screen that way, or a control of the tab's newest view, such as E4, to bring it into view.",
    ),
});

const DESCRIPTION =
  'Scrolls an open tab, and shows you a picture of what the tab shows after. isAtEnd says whether it can go no further that way. The words of the page come from computer_browser_read.';

export function buildBrowserScroll(plan: ActPlan) {
  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${SLEEP_NOTE}`,
    input,
    opens: 'last',
    whileHeld: 'refused',
    showsPicture: true,
    leavesOut: 'words',
    check: (asked, tx) => checkTab(tx, asked.tabID),
    reach: async (asked, tx) => ({
      hosts: await readTabHosts(tx, asked.tabID),
      changesData: false,
    }),
    describe: (asked) => ({
      sentence: `Scroll the page in tab ${asked.tabID} of the computer's browser`,
      fields: [],
    }),
    readAsk: (context, asked) =>
      readTabAsk(plan, context, asked.tabID, {
        kind: 'scroll',
        tab: asked.tabID,
        to: asked.to,
        withPicture: true,
      }),
  });
}
