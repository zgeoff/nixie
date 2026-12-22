// oxlint-disable-next-line import/no-unassigned-import -- Vite emits the standalone preview stylesheet from this entry.
import '../styles.css';
import { screenContentSchema } from '@heynixie/contract';
import { createBackgroundWork } from '@zgeoff/std';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { documentBody } from '../components/document-body';
import { deviceLayoutSchema } from './device-layout-schema';
import { PreviewSurface } from './preview-surface';
import { fitText } from './use-fit-text';

const blocks = z.object({ kind: z.literal('blocks'), blocks: z.array(screenContentSchema) });
const layout = z.object({ kind: z.literal('layout'), layout: deviceLayoutSchema.unwrap() });

const preview = z.object({
  surface: z.discriminatedUnion('kind', [blocks, layout]),
  images: z.record(z.string(), z.string()),
  nowMs: z.number(),
  timeZone: z.string(),
  theme: z.enum(['dark', 'light']),
});

async function runPreview(): Promise<void> {
  const container = document.querySelector<HTMLElement>('#root');
  const data = document.querySelector('#preview-data')?.textContent;

  if (container === null || data === undefined || data === '') {
    throw new Error('The device preview needs a root and its data.');
  }

  const input = preview.parse(JSON.parse(data));

  document.documentElement.dataset['theme'] = input.theme;
  document.body.className = documentBody;
  container.inert = true;

  const root = createRoot(container);

  flushSync(() => {
    root.render(<PreviewSurface {...input} />);
  });

  // The local frames and images start loading at mount. A late font can change the size
  // of the text without resizing its box, so fit once more after the assets settle.
  const frames = Array.from(
    container.querySelectorAll('iframe'),
    (frame) =>
      new Promise<void>((resolve) => {
        frame.addEventListener(
          'load',
          () => {
            resolve();
          },
          { once: true },
        );
      }),
  );

  await Promise.allSettled([
    ...frames,
    ...Array.from(document.images, (image) => image.decode()),
    document.fonts.ready,
  ]);

  for (const box of container.querySelectorAll<HTMLElement>('[data-fit="box"]')) {
    const text = box.firstElementChild;

    if (text instanceof HTMLElement) {
      fitText(box, text);
    }
  }

  Reflect.set(globalThis, '__nixieReady', true);
}

// The program that draws the preview reads the errors of the page.
const background = createBackgroundWork({
  onError: (error) => {
    globalThis.reportError(error);
  },
});

background.run('draw the preview', runPreview);
