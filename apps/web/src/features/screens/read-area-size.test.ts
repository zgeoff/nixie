import { expect, onTestFinished, test } from 'bun:test';
import { readAreaSize } from './read-area-size.ts';

test("it gives the size in the screen's own pixels", () => {
  const area = document.createElement('div');
  const ratio = globalThis.devicePixelRatio;

  onTestFinished(() => {
    globalThis.devicePixelRatio = ratio;
  });

  globalThis.devicePixelRatio = 2;

  Object.defineProperties(area, { clientWidth: { value: 1000 }, clientHeight: { value: 600 } });

  expect(readAreaSize(area)).toMatchObject({ width: 2000, height: 1200, pixelRatio: 2 });
});
