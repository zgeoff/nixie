import { toSettledResult } from '@zgeoff/std';
import type { BrowserContext, Frame, Page } from 'playwright-core';
import { readFrameTree } from './read-frame-tree.ts';
import { toOrigin } from './to-origin.ts';

// the last site that each frame showed
const lastSites = new WeakMap<Frame, string>();

// Notes each site that a frame of the browser goes to, because a frame can send itself on to a page
// that has no origin, such as one at a data address.
export function watchFrameSites(context: BrowserContext): void {
  for (const page of context.pages()) {
    watchPage(page);
  }

  context.on('page', watchPage);
}

// The origin of the site that a frame's words come from, or the text `null` when no site wrote them.
// A page with no web address, such as a blank one, has the origin that the browser gives it. One
// with no origin of its own has that of the site it came from, or else of what holds or opened it.
export async function readFrameSite(frame: Frame): Promise<string> {
  const shown = toOrigin(frame.url());

  if (isWebOrigin(shown)) {
    return shown;
  }

  // A frame can leave while the browser is reporting its origin.
  const last = lastSites.get(frame);
  const parent = frame.parentFrame();

  const tree = await toSettledResult(readFrameTree(frame));

  const own =
    tree.status === 'fulfilled' ? toOrigin(tree.value?.frame.securityOrigin ?? '') : 'null';

  if (isWebOrigin(own)) {
    return own;
  }

  if (last !== undefined) {
    return last;
  }

  const opener = parent === null ? await frame.page().opener() : null;
  const source = parent ?? opener?.mainFrame() ?? null;

  return source === null ? 'null' : readFrameSite(source);
}

export function isWebOrigin(origin: string): boolean {
  return /^https?:/u.test(origin);
}

function watchPage(page: Page): void {
  for (const frame of page.frames()) {
    noteSite(frame);
  }

  page.on('framenavigated', noteSite);
}

function noteSite(frame: Frame): void {
  const origin = toOrigin(frame.url());

  if (isWebOrigin(origin)) {
    lastSites.set(frame, origin);
  }
}
