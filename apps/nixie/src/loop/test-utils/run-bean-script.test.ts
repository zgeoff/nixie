import { expect, test } from 'bun:test';
import { runBeanScript } from './run-bean-script.ts';

test('it shows the model the same prompt, tools and messages on the threads service as when the loop polled', async () => {
  const polled = await runBeanScript({ isPolled: true });
  const served = await runBeanScript({});

  expect(served).toStrictEqual(polled);
});
