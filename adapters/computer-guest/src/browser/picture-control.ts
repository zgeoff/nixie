import type { GuestAsk } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import type { PictureClip } from '../page/take-picture.ts';
import { takePicture } from '../page/take-picture.ts';
import { watchFrameOrigins } from '../page/watch-frame-origins.ts';
import { readExpectedControl, stopChanged } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import type { Tab } from './types.ts';

const windowSchema = z.object({ width: z.number(), height: z.number() });

// A picture of one control, cut to what the window shows of it. It never scrolls the page, so a
// person at the desktop keeps the view they have.
export async function pictureControl(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'picture-control' }>,
): Promise<TabReply> {
  const found = await readExpectedControl(tab, ask);
  const held = await found?.element.boundingBox();

  const box = held ?? null;

  const size: unknown = await tab.page.evaluate(
    '({ width: window.innerWidth, height: window.innerHeight })',
  );

  const clip = box === null ? null : clipToWindow(box, windowSchema.parse(size));

  if (clip === null) {
    return stopChanged(tab);
  }

  // a frame may lie over the control
  const watch = watchFrameOrigins(tab.page, { countsPage: true });

  const taken = await toSettledResult(takePicture(tab.page, clip));
  const shown = await watch.end();

  if (taken.status === 'rejected') {
    throw taken.reason;
  }

  return { kind: 'picture', picture: taken.value, shown };
}

function clipToWindow(box: PictureClip, window: z.infer<typeof windowSchema>): PictureClip | null {
  const left = Math.max(0, box.x);
  const top = Math.max(0, box.y);
  const right = Math.min(window.width, box.x + box.width);
  const bottom = Math.min(window.height, box.y + box.height);

  return right - left < 1 || bottom - top < 1
    ? null
    : { x: left, y: top, width: right - left, height: bottom - top };
}
