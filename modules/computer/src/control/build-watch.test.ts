import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it refuses to watch when nixie has no computer', async () => {
  const ctx = await startComputerHost({ computer: { image: null } });
  const watched = await ctx.user.act('computer.watch', {});

  expect(watched).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'no-computer', message: 'This nixie has no computer to watch.' },
  });
});
