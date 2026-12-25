import type { Frame } from 'playwright-core';

// The address of a frame's document, as the browser says it, because a page can change what its own
// scripts read. A document with no web address of its own, such as one that the page around it
// wrote, has the address of that page.
export function toFrameAddress(frame: Pick<Frame, 'parentFrame' | 'url'>): string {
  const address = frame.url();
  const parent = frame.parentFrame();

  return parent === null || /^https?:/iu.test(address) ? address : toFrameAddress(parent);
}
