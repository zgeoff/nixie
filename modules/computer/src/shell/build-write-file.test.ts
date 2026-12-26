import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it answers with the path and the size in bytes', async () => {
  const ctx = await startComputerHost();

  const written = await ctx.assistant.act('computer.write-file', {
    path: 'notes/tide.md',
    text: 'café',
  });

  expect(written).toMatchObject({ kind: 'done', value: { path: 'notes/tide.md', bytes: 5 } });
});
