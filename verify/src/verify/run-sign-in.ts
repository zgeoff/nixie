import type { BrowserClient } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { pickSignInPage } from './pick-sign-in-page';
import { readSessionCheck } from './read-session-check';
import { runEnrolCode } from './run-enrol-code';
import type { SignInPage } from './types';

interface SignInContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec' | 'secrets'> {
  readonly drivers: {
    readonly browser: Pick<BrowserClient, 'reset' | 'goto' | 'snapshot' | 'type' | 'click'>;
  };
}

interface SignInRequest {
  readonly device: string;
  readonly reset: boolean;
}

interface SignedIn {
  readonly enrolled: boolean;
  readonly device: string | null;
}

// Signs the browser in as a user does on the enrol form, with a code from `nixie enrol-code`. A
// browser that already has a session keeps it, unless `reset` first clears the browser.
export async function runSignIn(ctx: SignInContext, request: SignInRequest): Promise<SignedIn> {
  const browser = ctx.drivers.browser;

  if (request.reset) {
    await browser.reset();
  }

  await browser.goto({ path: '/' });

  if ((await readSignInPage(browser, ['form', 'signed-in'])) === 'signed-in') {
    return { enrolled: false, device: null };
  }

  const enrol = await runEnrolCode(ctx, 'browser');

  await browser.type({ role: 'textbox', name: 'Enrolment code', value: enrol.code });
  await browser.type({ role: 'textbox', name: 'Device name', value: request.device });
  await browser.click({ role: 'button', name: 'Enrol' });

  await readSignInPage(browser, ['signed-in']);
  await readSessionCheck(ctx, request.device);

  return { enrolled: true, device: request.device };
}

const pageWaitMs = 10_000;
const pagePollMs = 250;

async function readSignInPage(
  browser: Pick<BrowserClient, 'snapshot'>,
  accepted: readonly SignInPage[],
): Promise<SignInPage> {
  const deadlineMs = performance.now() + pageWaitMs;

  for (;;) {
    const read = await browser.snapshot();

    const page = pickSignInPage(read.snapshot);

    if (page !== null && accepted.includes(page)) {
      return page;
    }

    if (performance.now() >= deadlineMs) {
      throw new WringerError('check-failed', {
        message: `the page at ${read.url} showed none of: ${accepted.join(', ')}`,
      });
    }

    await Bun.sleep(pagePollMs);
  }
}
