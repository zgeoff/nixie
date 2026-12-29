import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import { buildBrowserAddress } from './build-browser-address.ts';
import { checkTab, readTabAsk } from './read-tab-ask.ts';

const input = z.strictObject({
  tabID: browserInput.tabID,
  url: browserInput.url,
  linkID: browserInput.linkID,
});

const DESCRIPTION =
  'Opens another page in a tab that is already open, and returns a view of it. Use it when you are done with the page in the tab. For a tab of its own, use computer_browser_open.';

export function buildBrowserNavigate(plan: ActPlan & Parameters<typeof buildBrowserAddress>[0]) {
  const address = buildBrowserAddress(plan);

  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch'],
    opens: 'own',
    whileHeld: 'refused',
    check: async (asked, tx) => {
      const fault = await checkTab(tx, asked.tabID);

      return fault ?? address.check(asked, tx);
    },
    reach: address.reach,
    describe: address.describe,
    readAsk: async (context, asked) => {
      const found = await context.read((tx) =>
        address.read(asked, { ...tx, action: context.action }),
      );

      return found.kind === 'refused'
        ? found
        : readTabAsk(plan, context, asked.tabID, {
            kind: 'navigate',
            tab: asked.tabID,
            url: found.url,
            withPicture: true,
          });
    },
  });
}
