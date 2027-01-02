import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { postTestMessage } from '../../test-utils/post-test-message.ts';
import { startInstalledNixie } from './start-installed-nixie.ts';

test('it gives the very first turn every tool, when a message waited for nixie to start', async () => {
  const ctx = await startInstalledNixie();
  const idle = await ctx.start(null);

  await postTestMessage(idle.nixie.you, { message: 'Hello?' });

  await idle.nixie.stop({ graceMs: 0 });

  const running = await ctx.start([{ text: 'Hello.' }, { text: 'Still here.' }]);

  await waitFor(() => {
    expect(running.requests).toHaveLength(1);
  });

  await postTestMessage(running.nixie.you, { message: 'And now?' });

  await waitFor(() => {
    expect(running.requests).toHaveLength(2);
  });

  const [first, second] = running.requests.map((request) => request.tools.map((tool) => tool.name));

  expect({ first, isSame: JSON.stringify(first) === JSON.stringify(second) }).toStrictEqual({
    first: expect.arrayContaining(['threads_create', 'memory_recall']),
    isSame: true,
  });
});
