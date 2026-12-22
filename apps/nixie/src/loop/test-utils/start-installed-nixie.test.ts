import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { startInstalledNixie } from './start-installed-nixie.ts';

test('it gives the very first turn every tool, when a message waited for nixie to start', async () => {
  const ctx = await startInstalledNixie();
  const idle = await ctx.start(null);

  await idle.nixie.you.act('conversation.post', { text: 'Hello?' });
  await idle.nixie.stop();

  const running = await ctx.start([{ text: 'Hello.' }, { text: 'Still here.' }]);

  await waitFor(() => {
    expect(running.requests).toHaveLength(1);
  });

  await running.nixie.you.act('conversation.post', { text: 'And now?' });

  await waitFor(() => {
    expect(running.requests).toHaveLength(2);
  });

  const [first, second] = running.requests.map((request) => request.tools.map((tool) => tool.name));

  expect({ first, isSame: JSON.stringify(first) === JSON.stringify(second) }).toStrictEqual({
    first: expect.arrayContaining(['tasks_create', 'memory_recall']),
    isSame: true,
  });
});

test('it answers the message it was on when it was killed, once, with its memory', async () => {
  const ctx = await startInstalledNixie();

  const child = Bun.spawn(
    [
      process.execPath,
      new URL('run-installed-child.ts', import.meta.url).pathname,
      ctx.store.dataPath,
      ctx.store.rootKeyPath,
    ],
    { stdout: 'pipe', stderr: 'inherit' },
  );

  onTestFinished(() => {
    child.kill('SIGKILL');
  });

  const line = await child.stdout.getReader().read();

  const asked = new TextDecoder().decode(line.value);

  child.kill('SIGKILL');

  await child.exited;

  const running = await ctx.start([{ text: 'Under the pot.' }, { text: 'Twice?' }]);

  await waitFor(async () => {
    const texts = await running.readTexts();

    expect(texts).toStrictEqual(['Where is the shed key?', 'Under the pot.']);
  });

  const request = JSON.stringify(running.requests[0]?.messages);

  expect({
    asked: asked.startsWith('asked'),
    hasQuestion: request.includes('Where is the shed key?'),
    hasMemory: request.includes('The shed key is under the pot.'),
    requests: running.requests.length,
  }).toStrictEqual({ asked: true, hasQuestion: true, hasMemory: true, requests: 1 });
});
