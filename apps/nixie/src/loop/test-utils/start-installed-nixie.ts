import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { SCRIPTED_PROFILE } from './scripted-profile.ts';

// An installed store in a folder of its own, and the real start on it. null starts with no model, so
// nothing answers.
export async function startInstalledNixie() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-installed-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const start = async (replies: readonly ScriptedReply[] | null) => {
    const scripted = buildScriptedProvider(replies ?? []);

    const started = await startNixieHost(
      { ...store, zone: 'UTC' },
      {
        clock: systemClock,
        ids: systemIDs,
        onCommitHookError: () => {},
        ...(replies === null
          ? {}
          : {
              model: {
                bootstrap: { profile: SCRIPTED_PROFILE, contextWindow: 200_000 },
                makeProvider: () => scripted.provider,
              },
            }),
      },
    );

    invariant(started.kind === 'started', JSON.stringify(started));
    onTestFinished(() => started.nixie.stop());

    const readTexts = async () => {
      const read = await started.nixie.you.act('conversation.read', {});

      return read.kind === 'done'
        ? read.value.flatMap((message) => (message.state === 'present' ? [message.text] : []))
        : [];
    };

    return { nixie: started.nixie, requests: scripted.requests, readTexts };
  };

  return { store, start };
}
