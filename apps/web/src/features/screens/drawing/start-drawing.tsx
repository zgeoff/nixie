import { DRAWING_ELEMENT_ID, drawing } from '@heynixie/screen-page';
import { ignoreRejection } from '@zgeoff/std';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import invariant from 'tiny-invariant';
import { ScreenSurface } from '../screen-surface.tsx';
import { createDrawingFeed } from './create-drawing-feed.ts';

// Draws the screen that the document holds, once, and says on the window when the picture may be taken
// and what its pages reported.
export function startDrawing(): void {
  const root = document.querySelector('#root');
  const text = document.querySelector(`#${DRAWING_ELEMENT_ID}`)?.textContent;

  invariant(root !== null && text !== undefined, 'the document holds a drawing');

  const drawn = drawing.parse(JSON.parse(text));
  const held = createDrawingFeed(drawn);

  document.documentElement.dataset['theme'] = drawn.theme;

  flushSync(() => {
    createRoot(root).render(
      <ScreenSurface feed={held.feed} onTap={ignoreTap} scene={drawn.scene} />,
    );
  });

  Reflect.set(globalThis, 'pageErrors', held.errors);

  ignoreRejection(waitForContent(), 'the program that takes the picture has a limit of its own');
}

// Nobody touches a picture, and an event that a page sends as it loads reaches no one.
function ignoreTap(): void {}

// How long a page gets after it loaded, to ask for its data and to draw it.
const SETTLE_MS = 300;

async function waitForContent(): Promise<void> {
  const frames = Array.from(
    document.querySelectorAll('iframe'),
    (frame) =>
      new Promise((resolve) => {
        frame.addEventListener('load', resolve, { once: true });
      }),
  );

  await Promise.allSettled([
    ...frames,
    ...Array.from(document.images, (image) => image.decode()),
    document.fonts.ready,
  ]);

  if (frames.length > 0) {
    await new Promise((resolve) => {
      setTimeout(resolve, SETTLE_MS);
    });
  }

  Reflect.set(globalThis, 'isDrawn', true);
}
