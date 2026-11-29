import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeHostResponder } from '@heynixie/api';
import { startTestAPI } from '@heynixie/api/test-utils';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { startControlSocket } from '../part/start-control-socket';
import { buildAPIGate } from '../utils/build-api-gate';
import { buildHostClient } from './build-host-client';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-control-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const api = await startTestAPI();

  const path = join(directory, 'control.sock');

  const socket = await startControlSocket({
    path,
    respond: makeHostResponder({
      context: api.context,
      readMemory: () => null,
      readBackups: () => null,
      decide: buildAllowingDecisionPoint(),
      runInForceSeed: () => Promise.resolve(),
      readDefinitions: () => null,
      readPlaces: () => null,
      readInForce: () => null,
      wakeExports: () => {},
      runReset: () => Promise.reject(new Error('no reset runs in this test')),
      runConversationReset: () => Promise.reject(new Error('no reset runs in this test')),
      gate: buildAPIGate(),
    }),
  });

  onTestFinished(() => socket.stop());

  return { path };
}

test('it calls a host procedure through the socket, and decodes its dates', async () => {
  const ctx = await setupTest();
  const issued = await buildHostClient(ctx.path).sessions.issueCode();

  expect(issued).toStrictEqual({
    code: expect.toBeString(),
    expiresAt: new Date(1_000_000 + 15 * 60 * 1000),
  });
});
