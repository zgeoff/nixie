import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { messageRecordKinds, sessionHooks } from '@heynixie/api';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import { createTestClient } from '../test-utils/create-test-client';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  const hooks = sessionHooks.list();
  const kinds = messageRecordKinds.list();

  onTestFinished(() => {
    sessionHooks.set(hooks);
    messageRecordKinds.set(kinds);
  });

  return {
    hooks,
    kinds,
    speech: buildFakeSpeechLayer(),
  };
}

test('it restores the session hooks and captions if the control socket cannot start', async () => {
  const ctx = setupTest();

  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:studio'],
    beforeStart: async (files) => {
      await mkdir(join(files.dataDir, 'run', 'control.sock'), { recursive: true });
    },
  });

  const code = await nixie.exited;
  const failure = await nixie.waitForLogEvent('command.failed');

  expect(code).toBe(1);
  expect(failure['message']).toContain('control.sock');
  expect([sessionHooks.list(), messageRecordKinds.list()]).toStrictEqual([ctx.hooks, ctx.kinds]);
});

test('it restores the session hooks and captions if the HTTP port is occupied', async () => {
  const ctx = setupTest();
  const listener = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });

  onTestFinished(() => listener.stop(true));

  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:studio'],
    beforeStart: async (files) => {
      const config = await readFile(files.configPath, 'utf8');

      await writeFile(
        files.configPath,
        config.replace('port: 0', `port: ${String(listener.port)}`),
      );
    },
  });

  const code = await nixie.exited;

  expect(code).not.toBe(0);
  expect([sessionHooks.list(), messageRecordKinds.list()]).toStrictEqual([ctx.hooks, ctx.kinds]);
});

test('it closes a live session on the supplied speech layer when the server stops without push', async () => {
  const ctx = setupTest();

  const nixie = await startInProcessNixie({
    extraConfig: ['voice:', '  provider: grok-voice', '  credential: deployment:studio'],
    speech: ctx.speech,
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

      await writeFile(
        join(root, 'voice', 'voice.yaml'),
        'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.08\n',
      );
    },
  });

  const api = await createTestClient(nixie);
  const started = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await api.client.calls.connect({ callID: started.callID });

  nixie.signalStop();

  const code = await nixie.exited;

  expect(code).toBe(0);

  expect(ctx.speech.calls.filter((entry) => entry.method === 'close')).toStrictEqual([
    { method: 'close', sessionID: 'fake-session-1' },
  ]);

  expect([sessionHooks.list(), messageRecordKinds.list()]).toStrictEqual([ctx.hooks, ctx.kinds]);
});
