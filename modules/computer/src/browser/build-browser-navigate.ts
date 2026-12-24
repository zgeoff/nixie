import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import { describeOpen, toOpenReach } from './build-browser-open.ts';
import { makeAddressCheck, toCheckedAddress } from './make-address-check.ts';
import type { AddressChecks } from './make-address-check.ts';
import { checkTab, readTabAsk } from './read-tab-ask.ts';

const input = z.strictObject({ tabID: browserInput.tabID, url: browserInput.url });

const DESCRIPTION =
  'Opens another page in a tab that is already open, and returns a view of it. Use it when you are done with the page in the tab. For a tab of its own, use computer_browser_open.';

export function buildBrowserNavigate(plan: ActPlan & AddressChecks) {
  const checkAddress = makeAddressCheck(plan);

  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch'],
    opens: 'own',
    whileHeld: 'refused',
    check: async (asked, tx) => {
      const fault = await checkTab(tx, asked.tabID);

      return fault ?? checkAddress(asked.url, tx);
    },
    reach: (asked) => Promise.resolve(toOpenReach(asked.url)),
    describe: (asked) => describeOpen(asked.url),
    readAsk: (context, asked) =>
      readTabAsk(plan, context, asked.tabID, {
        kind: 'navigate',
        tab: asked.tabID,
        url: toCheckedAddress(asked.url),
        withPicture: true,
      }),
  });
}
