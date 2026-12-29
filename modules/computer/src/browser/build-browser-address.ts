import { invalid } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { buildRefused, refuseAct } from '../act/refuse-act.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { parseWebAddress } from '../page/parse-web-address.ts';
import type { ComputerOptions, ComputerScope } from '../types.ts';

type AddressPlan = Pick<ComputerOptions, 'readLinkAddress' | 'scanText'>;

type AddressTx = ReadTx<ComputerScope> & { readonly action: ActionOrigin };

interface AddressInput {
  readonly url?: string;
  readonly linkID?: string;
}

const LINK_MISSING =
  'That is no link of this session. A link ID works only in the session that showed it. Use the URL, or read the message or page that showed the link again.';

const ADDRESS_INVALID = 'write a whole http or https address, with no user name in it';
const HOLDS_SECRET = 'The address holds a secret that nixie keeps.';

export function buildBrowserAddress(plan: AddressPlan) {
  const read = async (asked: AddressInput, tx: AddressTx) => {
    const text =
      asked.linkID === undefined
        ? (asked.url ?? '')
        : await plan.readLinkAddress(tx.wired, tx.action, asked.linkID);

    if (text === null) {
      return buildRefused('unknown-id', LINK_MISSING);
    }

    const url = parseWebAddress(text);

    if (url === null) {
      return buildRefused('unreachable', ADDRESS_INVALID);
    }

    return plan.scanText(url, { isAddress: true }) === null
      ? { kind: 'address' as const, url }
      : buildRefused('holds-secret', HOLDS_SECRET);
  };

  return {
    read,
    check: async (asked: AddressInput, tx: AddressTx) => {
      if ((asked.url === undefined) === (asked.linkID === undefined)) {
        return invalid('url', 'pass one of url and linkID');
      }

      const found = await read(asked, tx);

      if (
        found.kind === 'refused' &&
        found.reason === 'unreachable' &&
        asked.linkID === undefined
      ) {
        return invalid('url', found.message);
      }

      return found.kind === 'address' ? undefined : refuseAct(found.reason, found.message);
    },
    reach: async (asked: AddressInput, tx: AddressTx) => {
      const found = await read(asked, tx);

      const host = found.kind === 'address' ? findSiteHost(found.url) : null;

      return { hosts: host === null ? [] : [host], changesData: false };
    },
    describe: async (asked: AddressInput, tx: ReadTx<ComputerScope>, action?: ActionOrigin) => {
      invariant(action !== undefined, 'the browser card needs the action that opened it');

      const found = await read(asked, { ...tx, action });

      invariant(found.kind === 'address', 'the browser address is no longer available');

      return {
        sentence: `Open a page of ${findSiteHost(found.url) ?? 'a site'} in the computer's browser`,
        fields: [
          { label: 'Address', value: found.url },
          { label: 'Also reaches', value: 'any site that the page loads parts from' },
        ],
        approveLabel: 'Open',
      };
    },
  };
}
