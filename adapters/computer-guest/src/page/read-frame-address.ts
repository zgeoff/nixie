import type { Frame } from 'playwright-core';
import { readFrameTree } from './read-frame-tree.ts';
import { toOrigin } from './to-origin.ts';

// The address of a frame's document, as the browser says it and no page can change. One with no web
// address, such as a frame that the page wrote, has that of the nearest page around it of the same
// origin, or else that origin. The text `null` stands for a hidden or unknown origin.
export async function readFrameAddress(frame: Frame): Promise<string> {
  const address = frame.url();

  if (frame.parentFrame() === null || isWebAddress(address)) {
    return address;
  }

  const tree = await readFrameTree(frame);

  const origin = toOrigin(tree?.frame.securityOrigin ?? '');

  if (origin === 'null') {
    return origin;
  }

  const around = listFramesAround(frame).find(
    (outer) => isWebAddress(outer.url()) && toOrigin(outer.url()) === origin,
  );

  return around?.url() ?? `${origin}/`;
}

function isWebAddress(address: string): boolean {
  return /^https?:/iu.test(address);
}

// the nearest first
function listFramesAround(frame: Frame): Frame[] {
  const parent = frame.parentFrame();

  return parent === null ? [] : [parent, ...listFramesAround(parent)];
}
