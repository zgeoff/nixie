import { onTestFinished } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIdleConversation } from '@heynixie/conversation/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { createTestIDs, manualClock, startInstalledHost } from '@heynixie/kernel/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';

// The conversation feature alone, on a store file that a test can read the bytes of.
export async function startConversationFile() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-conversation-files-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = await openSqliteStore(join(folder, 'data.db'), { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const idle = buildIdleConversation();

  const started = await startInstalledHost(opened.store, {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    clock: manualClock(1_800_000_000_000),
    ids: createTestIDs(),
    features: [idle.talk.feature],
    services: idle.services,
    importedActors: [
      { role: 'owner', id: 'owner', label: 'Owner' },
      { role: 'assistant', id: 'assistant', label: 'Assistant' },
    ],
    roles: { owner: 'Owner', assistant: 'Assistant' },
    mode: 'install',
  });

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  const host = started.host;
  const owner = host.actors.get('owner');

  invariant(owner !== undefined, 'the host has no owner');
  onTestFinished(() => host.stop());

  return {
    folder,
    ownerID: owner.id,
    owner: host.capability(owner, [
      'conversation.post',
      'conversation.read',
      'conversation.forget',
    ]),
    stop: () => host.stop(),
    readDataFiles: () =>
      readdirSync(folder).map((name) => ({
        name,
        bytes: readFileSync(join(folder, name)).toString('latin1'),
      })),
  };
}
