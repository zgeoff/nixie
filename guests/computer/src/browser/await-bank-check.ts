import type { Page } from 'playwright-core';
import { toOrigin } from './read-frame-fields';

export interface BankCheckTimes {
  // how long after the click the guest waits for a bank's check to show
  readonly settleMs: number;

  // how long the guest waits for the page to leave a check that showed
  readonly timeoutMs: number;
}

export const defaultBankCheckTimes: BankCheckTimes = { settleMs: 3000, timeoutMs: 300_000 };
const pollMs = 1000;

// After a click: waits for a frame of another origin to show over the page, or for the page itself
// to move to another origin, which is how a bank's check shows, and then for the page to leave it.
// `none` when no such check showed.
export async function awaitBankCheck(
  page: Page,
  allowedOrigins: readonly string[],
  times: BankCheckTimes,
): Promise<'none' | 'passed' | 'timeout'> {
  await Bun.sleep(times.settleMs);

  if (!(await probeCheckShown(page, allowedOrigins))) {
    return 'none';
  }

  const endsAtMs = Date.now() + times.timeoutMs;

  while (Date.now() < endsAtMs) {
    await Bun.sleep(pollMs);

    if (!(await probeCheckShown(page, allowedOrigins))) {
      return 'passed';
    }
  }

  return 'timeout';
}

// the smallest side of a frame that counts as a check the person must act on, in pixels
const minSideCheckPx = 100;

async function probeCheckShown(page: Page, allowedOrigins: readonly string[]): Promise<boolean> {
  const mainOrigin = toOrigin(page.url());

  if (mainOrigin !== 'null' && !allowedOrigins.includes(mainOrigin)) {
    return true;
  }

  const frames = page.frames().filter((frame) => frame !== page.mainFrame());

  for (const frame of frames) {
    const origin = toOrigin(frame.url());

    if (origin === 'null' || allowedOrigins.includes(origin)) {
      continue;
    }

    const box = await frame
      .frameElement()
      .then((element) => element.boundingBox())
      .catch(() => null);

    if (box !== null && box.width >= minSideCheckPx && box.height >= minSideCheckPx) {
      return true;
    }
  }

  return false;
}
