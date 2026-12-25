import type { Page } from 'playwright-core';
import { evaluateInFrame, readFrameIDs } from './evaluate-in-frame.ts';

// Runs a script in a world of the page's own that the page's scripts cannot reach, through the
// browser's debugging protocol. A page can redefine what its own scripts read, such as the window's
// height, and the guest must not take that on trust.
export async function evaluateIsolated(page: Page, script: string): Promise<unknown> {
  const session = await page.context().newCDPSession(page);

  try {
    const [own = ''] = await readFrameIDs(session);

    return await evaluateInFrame(session, own, script);
  } finally {
    await session.detach();
  }
}
