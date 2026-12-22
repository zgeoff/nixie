import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { createDeviceSession } from '../test-utils/create-device-session';
import { deviceStore } from '../test-utils/mocks/device-store';
import { renderHook } from '../test-utils/render-hook';
import { useDeviceFeed } from './use-device-feed';
import { useViewPixels } from './use-view-pixels';

interface WindowSize {
  readonly width: number;
  readonly height: number;
}

function setupTest() {
  const width = globalThis.innerWidth;
  const height = globalThis.innerHeight;

  onTestFinished(() => {
    globalThis.innerWidth = width;
    globalThis.innerHeight = height;
  });

  return {
    mount: () =>
      renderHook(() => {
        const feed = useDeviceFeed();

        useEffect(() => feed.retain(), [feed]);
        useViewPixels();
      }),
    resizeTo: (next: WindowSize) => {
      globalThis.innerWidth = next.width;
      globalThis.innerHeight = next.height;

      globalThis.dispatchEvent(new Event('resize'));
    },
    readThemes: () => deviceStore.resizes.findMany().map((row) => row.theme),
    readResizes: () =>
      deviceStore.resizes.findMany().map((row) => ({
        width: row.width,
        height: row.height,
        pixelRatio: row.pixelRatio,
      })),
  };
}

test('it reports a new theme when the window stays the same size', async () => {
  const ctx = setupTest();
  const root = document.documentElement;
  const previous = root.dataset['theme'];

  onTestFinished(() => {
    if (previous === undefined) {
      delete root.dataset['theme'];
    } else {
      root.dataset['theme'] = previous;
    }
  });

  root.dataset['theme'] = 'light';

  await createDeviceSession();

  ctx.mount();

  await waitFor(() => {
    expect(ctx.readThemes()).toStrictEqual(['light']);
  });

  root.dataset['theme'] = 'dark';

  await waitFor(() => {
    expect(ctx.readThemes()).toStrictEqual(['light', 'dark']);
  });
});

test('it reports the size of the window to the device once its stream opens', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.mount();

  await waitFor(() => {
    expect(ctx.readResizes()).toStrictEqual([
      {
        width: Math.round(globalThis.innerWidth * globalThis.devicePixelRatio),
        height: Math.round(globalThis.innerHeight * globalThis.devicePixelRatio),
        pixelRatio: globalThis.devicePixelRatio,
      },
    ]);
  });
});

test('it sends the latest size of the window after a burst of resize events', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.mount();

  await waitFor(() => {
    expect(ctx.readResizes()).toHaveLength(1);
  });

  ctx.resizeTo({ width: 700, height: 500 });
  ctx.resizeTo({ width: 710, height: 510 });

  await waitFor(() => {
    expect(ctx.readResizes()).toHaveLength(2);
  });

  expect(ctx.readResizes().at(-1)).toStrictEqual({
    width: Math.round(710 * globalThis.devicePixelRatio),
    height: Math.round(510 * globalThis.devicePixelRatio),
    pixelRatio: globalThis.devicePixelRatio,
  });
});
