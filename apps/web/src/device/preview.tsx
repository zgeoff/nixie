// oxlint-disable-next-line import/no-unassigned-import -- Vite emits the standalone preview stylesheet from this entry.
import '../styles.css';
import { deviceEventSchema, screenContentSchema } from '@heynixie/contract';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { documentBody } from '../components/document-body';
import type { PreviewData } from './preview-surface';
import { PreviewSurface } from './preview-surface';
import { fitText } from './use-fit-text';

const blocks = z.object({ kind: z.literal('blocks'), blocks: z.array(screenContentSchema) });

const preview = z.object({
  surface: z.union([blocks, deviceEventSchema]),
  images: z.record(z.string(), z.string()),
  nowMs: z.number(),
  timeZone: z.string(),
});

function parsePreviewData(text: string): PreviewData {
  const data = preview.parse(JSON.parse(text));
  const surface = data.surface;

  if (surface.kind === 'blocks') {
    return { ...data, surface };
  }

  if (surface.kind === 'layout' && surface.layout !== null) {
    return { ...data, surface: { kind: 'layout', layout: surface.layout } };
  }

  throw new Error('The device preview needs a layout or screen blocks.');
}

async function runPreview(): Promise<void> {
  const container = document.querySelector<HTMLElement>('#root');
  const data = document.querySelector('#preview-data')?.textContent;

  if (container === null || !data) {
    throw new Error('The device preview needs a root and its data.');
  }

  const input = parsePreviewData(data);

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

// oxlint-disable-next-line unicorn/prefer-top-level-await -- The preview runs as a classic script, which has no top-level await.
void runPreview();
