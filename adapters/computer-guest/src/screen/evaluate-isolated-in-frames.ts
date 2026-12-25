import { toSettledResult } from '@zgeoff/std';
import type { Frame, Page } from 'playwright-core';
import { evaluateInFrame, readFrameIDs } from './evaluate-in-frame.ts';

// Runs a script in the page and in every frame of it, out of reach of their own scripts, and gives
// what each one answered. One that can't be read has closed or moved, and gives nothing.
export async function evaluateIsolatedInFrames(page: Page, script: string): Promise<unknown[]> {
  // the browser gives a session to the page and to each frame of another site, which reaches the
  // frames of that site inside it, and refuses one to any other frame
  const targets = [page, ...page.frames().filter((frame) => frame !== page.mainFrame())];

  const answers = await Promise.all(
    targets.map((target) => toSettledResult(evaluateInTree(page, target, script))),
  );

  return answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
}

async function evaluateInTree(
  page: Page,
  target: Frame | Page,
  script: string,
): Promise<unknown[]> {
  const session = await page.context().newCDPSession(target);

  try {
    const ids = await readFrameIDs(session);

    const answers = await Promise.all(
      ids.map((id) => toSettledResult(evaluateInFrame(session, id, script))),
    );

    return answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
  } finally {
    await session.detach();
  }
}
