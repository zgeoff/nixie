import { openRuledProxies } from '../proxy/open-ruled-proxies.ts';
import type { GuestProxies } from '../proxy/types.ts';

// The proxies a test opens to reach a site of its own: every name leads to this machine's loopback.
export function openTestGuestProxies(): GuestProxies {
  return openRuledProxies(() => Promise.resolve(['127.0.0.1']), {
    check: (address) => address === '127.0.0.1',
    refusal: 'which is not the test site',
  });
}
