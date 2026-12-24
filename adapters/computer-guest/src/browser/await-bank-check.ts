import type { Page } from 'playwright-core';
import { toOrigin } from '../page/to-origin.ts';

export interface BankCheckTimes {
  // how long after the click the guest waits for a bank's check to show
  readonly settleMs: number;

  // how long the guest waits for the page to leave a check that showed
  readonly timeoutMs: number;
}

export const DEFAULT_BANK_CHECK_TIMES: BankCheckTimes = { settleMs: 3000, timeoutMs: 300_000 };
const POLL_MS = 1000;

// After a click: waits for a frame of another origin to show over the page, which is how a bank's
// check shows, and then for the page to leave it. `none` when no such frame showed. A page that moves
// whole to another origin may be a check or a receipt, so the wallet reads where the page landed.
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
    await Bun.sleep(POLL_MS);

    if (!(await probeCheckShown(page, allowedOrigins))) {
      return 'passed';
    }
  }

  return 'timeout';
}

// the smallest side of a frame that counts as a check the person must act on, in pixels
const MIN_SIDE_CHECK_PX = 100;

async function probeCheckShown(page: Page, allowedOrigins: readonly string[]): Promise<boolean> {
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

    if (box !== null && box.width >= MIN_SIDE_CHECK_PX && box.height >= MIN_SIDE_CHECK_PX) {
      return true;
    }
  }

  return false;
}
