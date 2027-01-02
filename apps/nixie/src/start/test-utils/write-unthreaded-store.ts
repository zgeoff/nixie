import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import type { Nixie } from '../assemble-nixie.ts';
import { systemIDs } from '../system-ids.ts';
import { startTestNixie } from './start-test-nixie.ts';

// Writes an installed store into folder as an installation from before threads left it: one inbox,
// 'conversation', that no agent takes part in and no action caused, with the messages in it. No turn
// begins on them here, because the inbox has no agent to take one.
export async function writeUnthreadedStore(
  folder: string,
  messages: readonly string[],
): Promise<InstalledStore> {
  const installed = await writeInstalledStore(folder);

  const held: { conversation: Nixie['built']['assistant']['conversation'] | null } = {
    conversation: null,
  };

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC' },
    deps: {
      clock: systemClock,
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => buildScriptedProvider().provider },
    },

    // The operation that wrote these messages, which the distribution no longer installs.
    add: () => ({ features: [], rows: { 'conversation.post': ['you'] } }),
    onBuilt: (nixie) => {
      const conversation = nixie.built.assistant.conversation;

      Object.assign(conversation.feature.operations, {
        'conversation.post': conversation.singleThreadFeature.operations['conversation.post'],
      });

      held.conversation = conversation;
    },
  });

  invariant(started.kind === 'started', () => `the start was refused: ${JSON.stringify(started)}`);

  try {
    invariant(held.conversation !== null, 'the start built nixie');

    await started.nixie.host.writePorts(held.conversation.open);

    for (const text of messages) {
      const posted = await started.nixie.you.actByName('conversation.post', { text });

      invariant(posted.kind === 'done', () => `the post ended ${JSON.stringify(posted)}`);
    }
  } finally {
    await started.nixie.stop({ graceMs: 0 });
  }

  return installed;
}
