import { invalid, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { parseWebAddress } from '../page/parse-web-address.ts';
import type { ComputerOptions, ComputerScope } from '../types.ts';

export type AddressChecks = Pick<ComputerOptions, 'scanText' | 'wasTyped'>;

// Refuses an address that is no web address, and one that would carry a secret to its site. One that
// the user typed themselves may look like a key.
export function makeAddressCheck(checks: AddressChecks) {
  return async (
    text: string,
    tx: ReadTx<ComputerScope> & { readonly action: Pick<ActionOrigin, 'cause'> },
  ) => {
    const address = parseWebAddress(text);

    if (address === null) {
      return invalid('url', 'write a whole http or https address, with no user name in it');
    }

    // With a space in it, the text holds more of the message than one address.
    const wasTyped = await checks.wasTyped(tx.wired, tx.action, text);

    const isTyped = wasTyped && !/\s/u.test(text);
    const match = checks.scanText(address, { shapes: !isTyped, isAddress: true });

    return match === null
      ? undefined
      : refuse({
          kind: 'holds-secret' as const,
          message: 'The address holds a secret, which its site would get.',
        });
  };
}

// The address as every check compared it. An input past the check always has one.
export function toCheckedAddress(text: string): string {
  const address = parseWebAddress(text);

  if (address === null) {
    throw new Error('an address reached the browser unchecked');
  }

  return address;
}
