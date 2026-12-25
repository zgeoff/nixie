import { toSettledResult } from '@zgeoff/std';
import type { Frame } from 'playwright-core';

// Runs a press, typing or a scroll in a frame to its end. Playwright gives up on a busy page after its
// limit, but input that the browser already sent waits in the page and lands once the page yields. So
// a failed one ends only after the page has answered.
export async function runInput(frame: Frame, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    // fails for a frame that is gone, where nothing can land
    await toSettledResult(
      frame.evaluate('new Promise((resolve) => { setTimeout(() => resolve(null), 0); })'),
    );

    throw error;
  }
}
