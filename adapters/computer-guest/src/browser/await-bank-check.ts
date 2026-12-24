import type { Clock } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import { toOrigin } from '../page/to-origin.ts';

export interface BankCheckWait {
  // how long after the press the guest waits for a bank's check to show
  readonly settleMs: number;

  // how long the guest waits for the page to leave a check that showed
  readonly limitMs: number;
  readonly clock: Clock;

  // ends the wait once nobody waits for its answer
  readonly signal: AbortSignal;
}

const POLL_MS = 1000;

// After a press: waits for a frame of another origin to show over the page, which is how a bank's
// check shows, and then for the page to leave it. A page that moves whole to another origin may be a
// check or a receipt, so nixie judges that by where the page landed.
export async function awaitBankCheck(
  page: Page,
  allowedOrigins: readonly string[],
  wait: BankCheckWait,
): Promise<'none' | 'passed' | 'timeout'> {
  await wait.clock.sleep(wait.settleMs);

  const hasShown = await probeCheckShown(page, allowedOrigins);

  if (!hasShown) {
    return 'none';
  }

  const endsAtMs = wait.clock.now() + wait.limitMs;

  while (wait.clock.now() < endsAtMs && !wait.signal.aborted) {
    await wait.clock.sleep(POLL_MS);

    const isShown = await probeCheckShown(page, allowedOrigins);

    if (!isShown) {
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
