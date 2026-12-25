import { expect, test } from 'bun:test';
import type { HeldHost } from './make-stop-host.ts';
import { makeStopHost } from './make-stop-host.ts';

test('it stops the host at once and lets go of it', async () => {
  const stops: unknown[] = [];

  const held: HeldHost = {
    nixie: {
      stop: (options) => {
        stops.push(options);

        return Promise.resolve();
      },
    },
  };

  await makeStopHost(held)();

  expect({ stops, held }).toStrictEqual({ stops: [{ graceMs: 0 }], held: { nixie: null } });
});

test('it does nothing for a host that never started', async () => {
  const held: HeldHost = { nixie: null };

  await makeStopHost(held)();

  expect(held).toStrictEqual({ nixie: null });
});
