import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it copies a file out of the computer, with an ID to send it by', async () => {
  const ctx = await startComputerHost();

  ctx.desktop.files.set('out/report.csv', new TextEncoder().encode('tide,height'));

  const exported = await ctx.assistant.act('computer.export-file', { path: 'out/report.csv' });

  expect(exported).toMatchObject({
    kind: 'done',
    value: { fileID: expect.any(String), bytes: 11 },
  });
});
