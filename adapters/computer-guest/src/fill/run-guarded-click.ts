import { toSettledResult } from '@zgeoff/std';
import type { JSHandle } from 'playwright-core';
import type { GuardedControl } from './read-guarded-control.ts';
import { IDENTITY_SCRIPT } from './read-guarded-control.ts';

export interface GuardedClick {
  readonly submit: GuardedControl;

  // the texts that must read the same as the press lands
  readonly expected: readonly GuardedControl[];
}

// blocked: the press went out and the guard cancelled it, or it never went out.
export type ClickOutcome = 'clicked' | 'blocked';

// The longest the press waits for the control, which was ready a moment before.
const CLICK_LIMIT_MS = 1000;

interface ArmedGuard {
  readonly end: () => unknown;
}

type ArmGuard = (held: unknown) => ArmedGuard;

// Listens for the next click on the submit, on the window and before any listener of the page's.
const ARM_FUNCTION = `({ submit, identity, expected }) => {
  ${IDENTITY_SCRIPT}
  const state = { outcome: 'none' };
  const isSame = () => submit.isConnected && !submit.disabled && identityOf(submit) === identity &&
    expected.every((one) => one.element.isConnected && textOf(one.element) === one.text);
  const listener = (event) => {
    // a press inside a shadow root names only the root's host as its target
    if (!event.composedPath().includes(submit)) return;
    window.removeEventListener('click', listener, true);
    if (isSame()) {
      state.outcome = 'passed';
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    state.outcome = 'blocked';
  };
  window.addEventListener('click', listener, true);
  return {
    end: () => {
      window.removeEventListener('click', listener, true);
      // a browser sends no click to a control that went disabled under the press
      return state.outcome === 'none' && submit.disabled ? 'blocked' : state.outcome;
    },
  };
}`;

// Presses the submit once, with a listener in front of the page's own that cancels the press unless
// the submit and the texts still are what they were. A cancelled press is never tried again, since
// code of the page that ran first may have seen it.
export async function runGuardedClick(click: GuardedClick): Promise<ClickOutcome> {
  const frame = click.submit.frame;

  const made = await frame.evaluateHandle<ArmGuard>(ARM_FUNCTION);

  // a text in another frame was read a moment before, and no script can hold both frames
  const near = click.expected.filter((one) => one.frame === frame);

  const guard = await made.evaluateHandle((arm, held) => arm(held), {
    submit: click.submit.element,
    identity: click.submit.identity,
    expected: near.map((one) => ({ element: one.element, text: one.text })),
  });

  const pressed = await toSettledResult(
    // oxlint-disable-next-line typescript/no-deprecated -- a click still waits for the page it leads to, until Playwright drops the option
    click.submit.element.click({ timeout: CLICK_LIMIT_MS, noWaitAfter: true }),
  );

  const outcome = await readOutcome(guard);

  if (outcome === 'blocked') {
    return 'blocked';
  }

  return outcome === 'none' && pressed.status === 'rejected' ? 'blocked' : 'clicked';
}

// A page that is gone was left by the press, because nothing else moved it in that moment.
async function readOutcome(guard: JSHandle<ArmedGuard>): Promise<unknown> {
  try {
    return await guard.evaluate((held) => held.end());
  } catch {
    return 'left';
  }
}
