import type { BrowserClient } from '@wringer/browser';
import { WringerError } from '@wringer/core';
import { monotonicClock } from './constants.ts';
import type { WaitClock } from './types.ts';

type ConnectBrowser = Pick<BrowserClient, 'click' | 'goto' | 'snapshot' | 'type'>;

const CONNECT = 'Connect a Google account';
const SAVE_CLIENT = 'Save the client';

// Connects an account of the stand-in for Google as the user does on the page, with an invented client
// when none is set. nixie asks for a passkey at the first press that needs one, while it holds none.
export async function runGoogleConnect(
  browser: ConnectBrowser,
  account: string,
  clock: WaitClock = monotonicClock,
): Promise<{ readonly account: string }> {
  await browser.goto({ path: '/google' });

  const page = await waitForPage(
    browser,
    clock,
    (shown) =>
      hasButton(shown, SAVE_CLIENT) || shown.includes('nixie signs you in with the client'),
  );

  if (hasButton(page, SAVE_CLIENT)) {
    await browser.type({
      role: 'textbox',
      name: 'Client ID',
      value: 'greenhouse.apps.googleusercontent.com',
    });

    await browser.type({ label: 'Client secret', value: 'client-secret-of-nobody' });
    await browser.click({ role: 'button', name: SAVE_CLIENT });

    await waitPastPasskey(browser, clock, 'nixie signs you in with the client');
  }

  await browser.click({ role: 'button', name: CONNECT });

  await waitPastPasskey(browser, clock, `Allow ${account}`);

  await browser.click({ role: 'button', name: `Allow ${account}` });

  await waitForPage(
    browser,
    clock,
    (shown) => hasButton(shown, CONNECT) && shown.includes(`listitem "${account}"`),
  );

  return { account };
}

const pageWaitMs = 15_000;
const pagePollMs = 250;

async function waitForPage(
  browser: ConnectBrowser,
  clock: WaitClock,
  isShown: (snapshot: string) => boolean,
): Promise<string> {
  const deadlineMs = clock.nowMs() + pageWaitMs;

  for (;;) {
    const read = await browser.snapshot();

    if (isShown(read.snapshot)) {
      return read.snapshot;
    }

    if (clock.nowMs() >= deadlineMs) {
      throw new WringerError('check-failed', {
        message: `the page never went on to the next step of the sign-in, and shows:\n${read.snapshot}`,
      });
    }

    await clock.sleep(pagePollMs);
  }
}

function hasButton(snapshot: string, name: string): boolean {
  return snapshot.includes(`button "${name}"`);
}

const ADD_PASSKEY = 'Add a passkey';

// Waits until the page shows the text, and adds a passkey when nixie asks for one on the way.
async function waitPastPasskey(
  browser: ConnectBrowser,
  clock: WaitClock,
  text: string,
): Promise<void> {
  const shown = await waitForPage(
    browser,
    clock,
    (page) => page.includes(text) || hasButton(page, ADD_PASSKEY),
  );

  if (!shown.includes(text)) {
    await browser.click({ role: 'button', name: ADD_PASSKEY });

    await waitForPage(browser, clock, (page) => page.includes(text));
  }
}
