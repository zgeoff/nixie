import { expect, jest, onTestFinished, test } from 'bun:test';
import { waitForFrame } from './wait-for-frame.ts';

// A canvas whose pixels all have the alpha that the test gives, because the tests' DOM draws nothing.
function setupTest() {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const target = document.createElement('div');
  const canvas = document.createElement('canvas');
  const drawing = { alpha: 0 };

  canvas.width = 320;
  canvas.height = 200;

  Object.defineProperty(canvas, 'getContext', {
    value: () => ({ getImageData: () => ({ data: [0, 0, 0, drawing.alpha] }) }),
  });

  target.append(canvas);

  const frames = { count: 0 };

  const stop = waitForFrame(target, () => {
    frames.count += 1;
  });

  onTestFinished(stop);

  return { drawing, frames, stop };
}

test('it says nothing while the canvas is see-through', () => {
  const ctx = setupTest();

  jest.advanceTimersByTime(200);

  expect(ctx.frames.count).toBe(0);
});

test('it says once that the canvas shows a picture', () => {
  const ctx = setupTest();

  ctx.drawing.alpha = 255;

  jest.advanceTimersByTime(200);

  expect(ctx.frames.count).toBe(1);
});

test('it says nothing after it is stopped', () => {
  const ctx = setupTest();

  ctx.stop();

  ctx.drawing.alpha = 255;

  jest.advanceTimersByTime(200);

  expect(ctx.frames.count).toBe(0);
});
