import { checkNetworkPass } from '@heynixie/kernel';
import type { Network } from '@heynixie/network';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import invariant from 'tiny-invariant';

// The push service that the browser of a check registers with. Nothing answers at this address.
const PUSH_ORIGIN = 'https://push.verify.test';

// The given network, but a push to a check's browser goes nowhere: what the browser would read is
// printed as one line. The browser made its keys up and put them in its address, so this reads each
// push with nothing else.
export function buildRecordedPushNetwork(given: Network, print: (line: string) => void): Network {
  return {
    ...given,
    fetch: (pass, url, init) => {
      const asked = new URL(url);

      if (asked.origin !== PUSH_ORIGIN) {
        return given.fetch(pass, url, init);
      }

      // The kernel leaves this check to the network. Without it, a push that the work never named would
      // get an answer here, where the real network refuses it.
      checkNetworkPass(pass, url);

      const keys = /^\/send\/(?<privateKey>[\w-]+)\.(?<auth>[\w-]+)$/u.exec(asked.pathname)?.groups;
      const body = init?.body;

      invariant(
        keys?.['privateKey'] !== undefined && keys['auth'] !== undefined,
        "the address of a check's browser holds its keys",
      );

      invariant(body instanceof Uint8Array, 'a push has a body');

      const browser = createTestBrowser(PUSH_ORIGIN, {
        privateKey: Buffer.from(keys['privateKey'], 'base64url'),
        auth: Buffer.from(keys['auth'], 'base64url'),
      });

      print(JSON.stringify({ event: 'push.received', push: browser.readPush(body) }));

      return Promise.resolve(new Response(null, { status: 201 }));
    },
  };
}
