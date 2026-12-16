import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import { startConversationAlone } from './start-conversation-alone.ts';

test('it posts and reads messages with no sender wired', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'conversation-alone-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const host = await startConversationAlone({
    dataPath: join(folder, 'data.db'),
    keyRing: openLocalKeyRing(new Uint8Array(32).fill(9)),
  });

  onTestFinished(() => host.running.stop());

  const client = host.running.client(host.owners[0] ?? { actorID: 'missing', role: 'owner' }, [
    'conversation.post',
    'conversation.read',
  ]);

  await client.call('conversation.post', { text: 'Morning' });

  const read = await client.call('conversation.read', {});

  expect(read).toStrictEqual({
    kind: 'done',
    value: [expect.objectContaining({ state: 'present', text: 'Morning' })],
  });
});
