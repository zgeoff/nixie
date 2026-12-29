import { expect, test } from 'bun:test';
import { startComputerHost } from '../test-utils/start-computer-host.ts';

test('it shows an ask to take over as waiting for the user until it lapses', async () => {
  const ctx = await startComputerHost();

  const read = () => ctx.host.readPorts((wired) => ctx.computer.waiting.read(wired));

  const none = await read();

  await ctx.assistant.act('computer.hand-over', { reason: 'A code' });

  const asked = await read();

  ctx.clock.advance(3_600_000);

  const lapsed = await read();

  expect({ none, asked, lapsed }).toStrictEqual({
    none: { items: [], nextAtMs: null },
    asked: {
      items: [
        {
          subject: { type: 'computer.desktop', id: expect.any(String) },
          sinceMs: 0,
          level: 'alert',
          text: 'A code',
        },
      ],
      nextAtMs: 3_600_000,
    },
    lapsed: { items: [], nextAtMs: null },
  });
});
