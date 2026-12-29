import type { BrowserClient } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import type { HttpClient } from '@wringer/http';
import { pickSignInPage } from './pick-sign-in-page.ts';
import { readDeviceCheck } from './read-device-check.ts';
import { runEnrolForm } from './run-enrol-form.ts';
import type { SignInPage } from './types.ts';

interface SignInContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec'> {
  readonly drivers: {
    readonly http: HttpClient;
    readonly browser: Pick<
      BrowserClient,
      'reset' | 'goto' | 'snapshot' | 'type' | 'click' | 'hover'
    >;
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
// browser that already has a session keeps it, unless `reset` first clears the browser. A preview signs
// in each browser that opens it, so its enrol form is a fault.
export async function runSignIn(ctx: SignInContext, request: SignInRequest): Promise<SignedIn> {
  const browser = ctx.drivers.browser;

  if (request.reset) {
    await browser.reset();
  }

  await browser.goto({ path: '/' });

  const accepted: readonly SignInPage[] =
    ctx.target === 'preview' ? ['signed-in'] : ['form', 'signed-in'];

  if ((await readSignInPage(browser, accepted)) === 'signed-in') {
    return { enrolled: false, device: null };
  }

  await runEnrolForm(ctx, { device: request.device });
  await readSignInPage(browser, ['signed-in']);
  await readDeviceCheck(ctx.drivers.http, request.device);

  return { enrolled: true, device: request.device };
}

const pageWaitMs = 10_000;
const pagePollMs = 250;

async function readSignInPage(
  browser: Pick<BrowserClient, 'snapshot' | 'click'>,
  accepted: readonly SignInPage[],
): Promise<SignInPage> {
  const deadlineMs = performance.now() + pageWaitMs;

  for (;;) {
    const read = await browser.snapshot();

    if (/^\s*- heading "Device permissions"/mu.test(read.snapshot)) {
      await browser.click({ role: 'button', name: 'Continue' });
    }

    const page = pickSignInPage(read.snapshot);

    if (page !== null && accepted.includes(page)) {
      return page;
    }

    if (performance.now() >= deadlineMs) {
      throw new WringerError('check-failed', {
        message: `the page showed none of: ${accepted.join(', ')}`,
      });
    }

    await Bun.sleep(pagePollMs);
  }
}
