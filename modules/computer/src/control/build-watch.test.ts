import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test.each([{}, { preview: true } as const])(
  'it refuses a watch with %j when nixie has no computer',
  async (input) => {
    const ctx = await startComputerHost({ computer: { image: null } });
    const watched = await ctx.user.act('computer.watch', input);

    expect(watched).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'no-computer', message: 'This nixie has no computer to watch.' },
    });
  },
);
