import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sandboxModelProvider } from '@heynixie/model-provider';
import type { ProviderProfile } from '@heynixie/model-provider';
import {
  buildMessagesStream,
  serveScriptedModelAPI,
  spawnProcessGuest,
} from '@heynixie/model-provider/test-utils';
import type { ProcessGuest, ScriptedAnswer } from '@heynixie/model-provider/test-utils';
import type { MemoryKillRead } from '@heynixie/sandbox';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildModelGuest } from '../release/build-model-guest.ts';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { startNixieHost } from '../start/start-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';

async function setupTest(answers: readonly ScriptedAnswer[]) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-memory-turn-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const built = await buildModelGuest(folder);

  invariant(built.success, 'the model guest did not build');

  const api = serveScriptedModelAPI(answers);

  onTestFinished(api.stop);

  const guests: ProcessGuest[] = [];

  // each guest's exit code, in start order, once it exits
  const exits: number[] = [];

  const recordExit = async (guest: ProcessGuest): Promise<void> => {
    const code = await guest.exited;

    exits.push(code);
  };

  onTestFinished(() => {
    for (const guest of guests) {
      guest.kill();
    }
  });

  // the sandbox's count of processes its memory limit killed
  const kills = { count: 4 };

  const readKills = (): Promise<MemoryKillRead> =>
    Promise.resolve({ kind: 'count', kills: kills.count });

  const makeProvider = (profile: ProviderProfile) =>
    sandboxModelProvider({
      profile,
      clock: systemClock,
      startGuest: () => {
        const guest = spawnProcessGuest({
          env: { PATH: Bun.env['PATH'] ?? '' },
          entryPath: join(folder, 'model-guest.js'),
        });

        guests.push(guest);
        void recordExit(guest);

        return Promise.resolve({
          ...guest.channel,
          memory: { limitMiB: 512, killsBefore: readKills(), readKills },
        });
      },
    });

  const rootKeyPath = join(folder, 'root.key');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath, zone: 'UTC' };

  const deps = {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: (error: unknown) => {
      throw error;
    },
  };

  const installed = await installNixieHost(config, deps);

  invariant(installed.kind === 'installed', `install refused: ${JSON.stringify(installed)}`);

  const started = await startNixieHost(config, {
    ...deps,
    model: {
      bootstrap: {
        profile: {
          api: 'anthropic-messages',
          model: 'claude-haiku-5-5',
          baseURL: api.baseURL,
          credential: { kind: 'api_key' },
          effort: 'low',
          cacheLifetime: 'short',
        },
        contextWindow: 200_000,
      },
      makeProvider,
    },
  });

  invariant(started.kind === 'started', `start refused: ${JSON.stringify(started)}`);
  onTestFinished(() => started.nixie.stop());

  const you = started.nixie.you;

  return {
    api,
    guests,
    exits,
    kills,
    post: (text: string) => you.act('conversation.post', { text }),
    interrupt: () => you.act('loop.interrupt', { threadID: 'conversation' }),
    readRequestEnds: async () => {
      const read = await you.act('loop.transcript', { threadID: 'conversation' });

      invariant(read.kind === 'done', `the transcript read ended ${read.kind}`);

      return read.value.filter((entry) => entry.kind === 'request-ended');
    },
  };
}

test('it ends the request, not the turn, with the memory limit when the sandbox counts a kill of its guest', async () => {
  const ctx = await setupTest([
    { ...buildMessagesStream({ blocks: [], stopReason: null }), isHeldOpen: true },
  ]);

  await ctx.post('Which beans grow best in shade?');

  await waitFor(() => {
    expect(ctx.api.requests).toHaveLength(1);
  });

  ctx.kills.count += 1;
  ctx.guests[0]?.kill();

  const ends = await waitFor(async () => {
    const read = await ctx.readRequestEnds();

    expect(read).toHaveLength(1);

    return read;
  });

  expect(ends).toStrictEqual([
    expect.objectContaining({
      detail: expect.objectContaining({ outcome: 'failed', error: 'guest' }),
      text: JSON.stringify({
        detail: 'the provider guest ran out of memory in its 512 MiB sandbox',
      }),
    }),
  ]);
});

test('it stops the guest and records the request as interrupted when you stop the turn mid-request', async () => {
  const ctx = await setupTest([
    { ...buildMessagesStream({ blocks: [], stopReason: null }), isHeldOpen: true },
  ]);

  await ctx.post('Which beans grow best in shade?');

  await waitFor(() => {
    expect(ctx.api.requests).toHaveLength(1);
  });

  await ctx.interrupt();

  const ends = await waitFor(async () => {
    const read = await ctx.readRequestEnds();

    expect(read).toHaveLength(1);

    return read;
  });

  await waitFor(() => {
    expect(ctx.exits).toHaveLength(1);
  });

  expect({ ends, exits: ctx.exits }).toStrictEqual({
    ends: [
      expect.objectContaining({ detail: expect.objectContaining({ outcome: 'interrupted' }) }),
    ],
    exits: [143],
  });
});
