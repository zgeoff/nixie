import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ignoreRejection, systemClock } from '@zgeoff/std';
import type { GuestServer } from '../daemon/start-guest-server.ts';
import { startGuestServer } from '../daemon/start-guest-server.ts';
import { connectTestClient } from '../test-utils/connect-test-client.ts';
import { createStubDesk } from '../test-utils/create-stub-desk.ts';
import { createWireClient } from '../test-utils/create-wire-client.ts';
import { runBridge } from './run-bridge.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'run-bridge-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const socketPath = join(folder, 'guest.sock');
  const guests: GuestServer[] = [];

  onTestFinished(async () => {
    await Promise.all(guests.map((guest) => guest.stop()));
  });

  const startGuest = async (): Promise<void> => {
    const name = `guest-${String(guests.length + 1)}`;

    const guest = await startGuestServer({
      socketPath,
      guestID: name,
      idleMs: 60_000,
      clock: systemClock,
      log: () => {},
      takeIsNewDisk: () => Promise.resolve(false),
      readMemoryKills: () => Promise.resolve(0),
      openDesk: () => createStubDesk(),
      stopDesktop: () => Promise.resolve(),
      onEnded: () => {},
    });

    guests.push(guest);
  };

  return {
    guests,
    socketPath,
    openBridge: (mode: 'watch' | 'preview' = 'watch') => {
      const input = new TransformStream<Uint8Array, Uint8Array>();

      const writer = input.writable.getWriter();

      const client = createWireClient((bytes) => {
        ignoreRejection(writer.write(bytes), 'a bridge that ended takes no more');
      });

      const ended = runBridge({
        input: input.readable,
        write: (bytes) => {
          client.receive(bytes);

          return Promise.resolve();
        },
        socketPath,
        lockPath: join(folder, 'guest.lock'),
        startGuest:
          mode === 'preview'
            ? null
            : () => {
                ignoreRejection(startGuest(), 'the bridge reports a guest that never starts');
              },
        startWaitMs: 3000,
        clock: systemClock,
      });

      return { ...client, ended, closeInput: () => writer.close() };
    },
  };
}

test('it starts one guest for two bridges that find none at the same moment', async () => {
  const ctx = await setupTest();
  const answers = await Promise.all([ctx.openBridge().greet(), ctx.openBridge().greet()]);

  expect({ guests: ctx.guests.length, names: answers.map((answer) => answer.guest) }).toStrictEqual(
    {
      guests: 1,
      names: ['guest-1', 'guest-1'],
    },
  );
});

test('it carries an ask and its reply', async () => {
  const ctx = await setupTest();

  const bridge = ctx.openBridge();

  await bridge.greet();

  const reply = await bridge.ask({ kind: 'screen' });

  expect(reply).toStrictEqual({ kind: 'done' });
});

test('it ends when its input closes, and leaves the guest running', async () => {
  const ctx = await setupTest();

  const bridge = ctx.openBridge();

  await bridge.greet();
  await bridge.closeInput();

  await bridge.ended;

  const next = await connectTestClient(ctx.socketPath).greet();

  expect(next.guest).toBe('guest-1');
});

test('it ends when the guest ends', async () => {
  const ctx = await setupTest();

  const bridge = ctx.openBridge();

  await bridge.greet();
  await ctx.guests[0]?.stop();

  await expect(bridge.ended).resolves.toBeUndefined();
});

test('it starts another guest when the one that runs works for another nixie', async () => {
  const ctx = await setupTest();

  await ctx.openBridge().greet('nixie-one');

  const other = await ctx.openBridge().greet('nixie-two');

  expect({ guests: ctx.guests.length, other: other.guest }).toStrictEqual({
    guests: 2,
    other: 'guest-2',
  });
});

test('it ends with no hello, and starts no guest', async () => {
  const ctx = await setupTest();

  const bridge = ctx.openBridge();

  await bridge.closeInput();

  await bridge.ended;

  expect(ctx.guests).toHaveLength(0);
});

test('it leaves an absent guest alone when a preview arrives as it goes to sleep', async () => {
  const ctx = await setupTest();

  const bridge = ctx.openBridge('preview');

  bridge.send({
    kind: 'hello',
    nixie: 'nixie-one',
    timeZone: 'UTC',
    locale: null,
    firstTab: 1,
    previewGuest: 'guest-1',
  });

  await bridge.ended;

  expect([ctx.guests.length, bridge.messages]).toStrictEqual([0, []]);
});
