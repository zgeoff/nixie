import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

// An installed store in a folder of its own, and the real start on it. null starts with no model, so
// nothing answers.
export async function startInstalledNixie() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-installed-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const start = async (replies: readonly ScriptedReply[] | null) => {
    const scripted = buildScriptedProvider(replies ?? []);

    const started = await startNixieHost(
      { ...store, homeZone: 'UTC' },
      {
        clock: systemClock,
        ids: systemIDs,
        log: () => {},
        ...(replies === null
          ? {}
          : {
              model: {
                ...buildScriptedModels(),
                harness: () => scripted.provider,
              },
            }),
      },
    );

    invariant(started.kind === 'started', JSON.stringify(started));

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return { nixie: started.nixie, requests: scripted.requests };
  };

  return { start };
}
