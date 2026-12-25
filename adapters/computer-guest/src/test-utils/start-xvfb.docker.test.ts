import { expect, onTestFinished, test } from 'bun:test';
import { startXvfb } from './start-xvfb.ts';

test('it starts two displays with different numbers', async () => {
  const first = await startXvfb();

  onTestFinished(first.stop);

  const second = await startXvfb();

  onTestFinished(second.stop);

  expect(first.display).toMatch(/^:\d+$/u);
  expect(second.display).not.toBe(first.display);
});
