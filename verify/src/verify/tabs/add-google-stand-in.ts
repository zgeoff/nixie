import type { Endpoints } from '@wringer/core';
import { ignoreRejection } from '@zgeoff/std';
import type { CDPSession } from 'playwright-core';

const SIGN_IN_HOST = 'accounts.google.com';

// Sends the tab to the target's stand-in when a page leaves for the sign-in page of Google, and ends
// any other request to a google.com address. So no check reaches the real Google. The tab's other
// requests never stop here.
export async function addGoogleStandIn(session: CDPSession, endpoints: Endpoints): Promise<void> {
  session.on('Fetch.requestPaused', (paused) => {
    const standIn = endpoints['googlePage'];

    const asked = new URL(paused.request.url);

    const answered =
      asked.host === SIGN_IN_HOST && standIn !== undefined
        ? session.send('Fetch.fulfillRequest', {
            requestId: paused.requestId,
            responseCode: 302,
            responseHeaders: [
              { name: 'location', value: `${standIn}${asked.pathname}${asked.search}` },
            ],
          })
        : session.send('Fetch.failRequest', {
            requestId: paused.requestId,
            errorReason: 'BlockedByClient',
          });

    ignoreRejection(answered, 'the tab closed, or left before the answer');
  });

  await session.send('Fetch.enable', { patterns: [{ urlPattern: 'https://*.google.com/*' }] });
}
