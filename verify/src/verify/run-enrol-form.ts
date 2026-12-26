import type { BrowserClient } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { monotonicClock } from './constants.ts';
import { runBrowserReset } from './run-browser-reset.ts';
import { runEnrolCode } from './run-enrol-code.ts';
import type { WaitClock } from './types.ts';

interface EnrolFormContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec'> {
  readonly drivers: {
    readonly browser: Pick<BrowserClient, 'type' | 'click' | 'hover'>;
  };
}

interface EnrolFormRequest {
  readonly device: string;
}

interface EnrolFormPorts {
  readonly clock: WaitClock;
  readonly runBrowserReset: (target: string) => Promise<void>;
}

const processPorts: EnrolFormPorts = { clock: monotonicClock, runBrowserReset };
const codeField = { role: 'textbox', name: 'Enrolment code' } as const;

// Nothing scrubs the code, because a repo command can't add it to the run's secrets. So the wait
// hovers, which keeps no evidence, and a failure clears the field, or the whole browser once the
// command is past its deadline.
export async function runEnrolForm(
  ctx: EnrolFormContext,
  request: EnrolFormRequest,
  ports: EnrolFormPorts = processPorts,
): Promise<EnrolFormRequest> {
  const browser = ctx.drivers.browser;

  const enrol = await runEnrolCode(ctx);

  await browser.type({ role: 'textbox', name: 'Device name', value: request.device });

  try {
    await browser.type({ ...codeField, value: enrol.code });
    await browser.click({ role: 'button', name: 'Enrol' });

    await declinePasskey(browser);
    await waitForNextPage(browser, ports.clock);
  } catch (error) {
    const [cleared] = await Promise.allSettled([browser.type({ ...codeField, value: '' })]);

    if (cleared.status === 'rejected') {
      await ports.runBrowserReset(ctx.target);
    }

    throw toCodeFreeError(error, enrol.code);
  }

  return { device: request.device };
}

const declineButton = { role: 'button', name: 'Not now' } as const;

// nixie offers a passkey after a sign-in with a host code, over the whole page. A nixie at an address
// that takes none offers nothing.
async function declinePasskey(browser: Pick<BrowserClient, 'click' | 'hover'>): Promise<void> {
  const [offered] = await Promise.allSettled([browser.hover(declineButton)]);

  if (offered.status === 'fulfilled') {
    await browser.click(declineButton);
  }
}

const nextPageElement = { role: 'textbox', name: 'Message' } as const;
const nextPageWaitMs = 30_000;
const nextPagePollMs = 250;

async function waitForNextPage(
  browser: Pick<BrowserClient, 'hover'>,
  clock: WaitClock,
): Promise<void> {
  const deadlineMs = clock.nowMs() + nextPageWaitMs;

  for (;;) {
    try {
      await browser.hover(nextPageElement);

      return;
    } catch (error) {
      if (clock.nowMs() >= deadlineMs) {
        throw error;
      }
    }

    await clock.sleep(nextPagePollMs);
  }
}

function toCodeFreeError(error: unknown, code: string): WringerError {
  const failure =
    error instanceof WringerError
      ? error
      : new WringerError('check-failed', { message: String(error) });

  const hide = (text: string): string => text.replaceAll(code, '[enrolment code]');
  const message = `the enrol form did not lead to the next page: ${hide(failure.message)}`;

  return new WringerError(failure.code, {
    message,
    ...(failure.hint === undefined ? {} : { hint: hide(failure.hint) }),
  });
}
