import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestMemory } from '@heynixie/memory/test-utils';
import { buildHostClient } from '../cli/build-host-client';
import { buildSeeder } from './build-seeder';
import { startTestControlSocket } from './start-test-control-socket';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-control-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return { path: join(directory, 'control.sock') };
}

test('it serves the host procedures over the memory given', async () => {
  const ctx = await setupTest();
  const memory = await startTestMemory();

  await startTestControlSocket({ path: ctx.path, readMemory: () => memory.store });

  const pending = await buildHostClient(ctx.path).memory.proposals.list();

  expect(pending).toStrictEqual([]);
});

test('it refuses a reset, since no server runs behind the socket', async () => {
  const ctx = await setupTest();

  await startTestControlSocket({ path: ctx.path });

  const reset = buildHostClient(ctx.path).reset();

  await reset.catch(() => {});

  expect(reset).rejects.toMatchObject({
    cause: { response: { status: 500 } },
    message: 'no server runs behind the test socket',
  });
});

test('it answers a reset with the reset it is given', async () => {
  const ctx = await setupTest();

  await startTestControlSocket({
    path: ctx.path,
    runReset: () =>
      Promise.resolve({
        lastSequence: 42,
        resetAt: new Date('2026-03-03T10:00:00Z'),
        keptSessions: 2,
      }),
  });

  const reset = await buildHostClient(ctx.path).reset();

  expect(reset).toStrictEqual({
    lastSequence: 42,
    resetAt: new Date('2026-03-03T10:00:00Z'),
    keptSessions: 2,
  });
});

test('it returns the API behind the socket, whose sessions the socket lists', async () => {
  const ctx = await setupTest();
  const api = await startTestControlSocket({ path: ctx.path });
  const session = await buildSeeder(api).identity({ deviceName: 'Kitchen tablet' });
  const sessions = await buildHostClient(ctx.path).sessions.list();

  expect(sessions).toPartiallyContain({ sessionID: session.sessionID });
});

test('it stops the socket when the test finishes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-control-'));

  const path = join(directory, 'control.sock');

  await startTestControlSocket({ path });

  onTestFinished(async () => {
    const exists = await Bun.file(path).exists();

    expect(exists).toBeFalse();
  });

  onTestFinished(() => rm(directory, { recursive: true, force: true }));
});
