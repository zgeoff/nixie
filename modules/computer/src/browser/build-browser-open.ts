import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { PAGE_NOTE, browserInput } from './browser-input.ts';
import { buildBrowserAddress } from './build-browser-address.ts';

const input = z.strictObject({ url: browserInput.url, linkID: browserInput.linkID });

const DESCRIPTION =
  'Opens a page in a new tab of your own browser, and returns a view of it: its viewID, its tabID and its words. The browser runs scripts and keeps its sign-ins, so use it for a site that needs you signed in or that asks you to click. 5 tabs can be open. When challenge is there, it says what keeps the page from you.';

export function buildBrowserOpen(plan: ActPlan & Parameters<typeof buildBrowserAddress>[0]) {
  const address = buildBrowserAddress(plan);

  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}`,
    input,
    effects: ['computer.fetch'],
    opens: 'own',
    whileHeld: 'refused',
    check: address.check,
    reach: address.reach,
    describe: address.describe,
    readAsk: async (context, asked) => {
      const found = await context.read((tx) =>
        address.read(asked, { ...tx, action: context.action }),
      );

      return found.kind === 'refused'
        ? found
        : { ask: { kind: 'open', url: found.url, withPicture: true }, view: null };
    },
  });
}
