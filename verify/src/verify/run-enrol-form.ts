import type { BrowserClient } from '@wringer/browser';
import type { DriveContext } from '@wringer/core';
import { WringerError } from '@wringer/core';
import { monotonicClock } from './constants';
import { runEnrolCode } from './run-enrol-code';
import type { EnrolKind, WaitClock } from './types';

interface EnrolFormContext extends Pick<DriveContext, 'target' | 'endpoints' | 'exec'> {
  readonly drivers: {
    readonly browser: Pick<BrowserClient, 'type' | 'click' | 'hover'>;
  };
}

interface EnrolFormRequest {
  readonly kind: EnrolKind;
  readonly device: string;
}

const codeField = { role: 'textbox', name: 'Enrolment code' } as const;

// A repo command cannot add the code to the run's secrets, so nothing may scrub it: the wait hovers
// the next page's element, which keeps no evidence, and a failure clears the field before a later
// command can snapshot it.
export async function runEnrolForm(
  ctx: EnrolFormContext,
  request: EnrolFormRequest,
  clock: WaitClock = monotonicClock,
): Promise<EnrolFormRequest> {
  const browser = ctx.drivers.browser;

  const enrol = await runEnrolCode(ctx, request.kind);

  await browser.type({ role: 'textbox', name: 'Device name', value: request.device });

  try {
    await browser.type({ ...codeField, value: enrol.code });
    await browser.click({ role: 'button', name: 'Enrol' });

    await waitForNextPage(browser, request.kind, clock);
  } catch (error) {
    await browser.type({ ...codeField, value: '' }).catch(() => null);

    throw toCodeFreeError(error, enrol.code);
  }

  return { kind: request.kind, device: request.device };
}

const nextPageElements = {
  browser: { role: 'textbox', name: 'Message' },
  device: { role: 'button', name: 'Switch on screen' },
} as const;

const nextPageWaitMs = 30_000;
const nextPagePollMs = 250;

async function waitForNextPage(
  browser: Pick<BrowserClient, 'hover'>,
  kind: EnrolKind,
  clock: WaitClock,
): Promise<void> {
  const deadlineMs = clock.nowMs() + nextPageWaitMs;

  for (;;) {
    try {
      await browser.hover(nextPageElements[kind]);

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
