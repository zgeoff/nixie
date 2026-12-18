import type { LookupFunction } from 'node:net';
import { isIP } from 'node:net';

// A lookup that answers with the address the caller checked, so no second one can differ.
export function makePinnedLookup(address: string): LookupFunction {
  const family = isIP(address);

  return (_host, options, answer) => {
    if (options.all === true) {
      answer(null, [{ address, family }]);
    } else {
      answer(null, address, family);
    }
  };
}
