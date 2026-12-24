import { z } from 'zod';
import { buildPageOperation } from '../page/build-page-operation.ts';
import type { ActPlan } from '../page/build-page-operation.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { PAGE_NOTE, SLEEP_NOTE, browserInput } from './browser-input.ts';
import { makeAddressCheck, toCheckedAddress } from './make-address-check.ts';
import type { AddressChecks } from './make-address-check.ts';

const input = z.strictObject({ url: browserInput.url });

const DESCRIPTION =
  'Opens a page in a new tab of your own browser, and returns a view of it: its viewID, its tabID and its words. The browser runs scripts and keeps its sign-ins, so use it for a site that needs you signed in or that asks you to click. 5 tabs can be open. When challenge or blocked is there, it says what keeps the page from you.';

export function buildBrowserOpen(plan: ActPlan & AddressChecks) {
  const checkAddress = makeAddressCheck(plan);

  return buildPageOperation(plan, {
    description: `${DESCRIPTION}${PAGE_NOTE}${SLEEP_NOTE}`,
    input,
    effects: ['computer.fetch'],
    opens: 'own',
    whileHeld: 'refused',
    check: (asked, tx) => checkAddress(asked.url, tx),
    reach: (asked) => Promise.resolve(toOpenReach(asked.url)),
    describe: (asked) => describeOpen(asked.url),
    readAsk: (_context, asked) => {
      const url = toCheckedAddress(asked.url);

      return Promise.resolve({ ask: { kind: 'open', url, withPicture: true }, view: null });
    },
  });
}

export function toOpenReach(url: string) {
  const host = findSiteHost(toCheckedAddress(url));

  return { hosts: host === null ? [] : [host], changesData: false };
}

export function describeOpen(url: string) {
  const address = toCheckedAddress(url);

  return {
    sentence: `Open a page of ${findSiteHost(address) ?? 'a site'} in the computer's browser`,
    fields: [
      { label: 'Address', value: address },
      { label: 'Also reaches', value: 'any site that the page loads parts from' },
    ],
    approveLabel: 'Open',
  };
}
