import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createDevices } from '@heynixie/devices';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { VaultOptions } from '@heynixie/vault';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { readNixieSettings } from '../config/read-nixie-settings.ts';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { listSessionKinds } from './list-session-kinds.ts';
import { pickNixieSettings } from './pick-nixie-settings.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost();

  const nixie = testHost.nixie;

  const conversation = nixie.host.capability(nixie.actors.assistant, ['rules.propose-mandate'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  return {
    proposeMandate: (until: number) =>
      conversation.act('rules.propose-mandate', {
        title: 'Garden notes',
        rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        until,
      }),
  };
}

test('it refuses a mandate the conversation proposes past 24 hours', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.proposeMandate(Date.parse('2100-01-01T00:00:00Z'));

  expect(proposed).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'expires_beyond_max',
      message: expect.stringContaining('at most 24 hours'),
      maxHours: 24,
      latestAtMs: expect.any(Number),
    },
    sentence: expect.stringContaining('at most 24 hours'),
  });
});

test('it takes the longest mandate and the times a card returns from the settings of a start', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-rule-settings-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const picked = pickNixieSettings(
    readNixieSettings({
      NIXIE_DATA_PATH: store.dataPath,
      NIXIE_ROOT_KEY_PATH: store.rootKeyPath,
      NIXIE_MANDATES_MAX_HOURS: '2',
      NIXIE_APPROVALS_DEFER_DEFAULT_MINUTES: '90',
      NIXIE_APPROVALS_DEFER_EVENING_AT: '19:30',
    }).settings,
    'start',
  );

  invariant(picked.kind === 'picked', 'the settings are complete');

  const started = await startNixieHost(picked.settings, {
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
  });

  invariant(started.kind === 'started', 'the host did not start');

  const nixie = started.nixie;

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const proposed = await nixie.host
    .capability(nixie.actors.assistant, ['rules.propose-mandate'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('rules.propose-mandate', {
      title: 'Garden notes',
      rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
      until: Date.now() + 3 * 60 * 60 * 1000,
    });

  const times = await nixie.you.act('rules.read-later-times', {});

  expect({ proposed, times }).toMatchObject({
    proposed: {
      kind: 'refused',
      refusal: {
        code: 'expires_beyond_max',
        message: expect.stringContaining('at most 2 hours'),
      },
    },
    times: {
      kind: 'done',
      value: { afterMinutes: 90, eveningAt: '19:30', morningAt: '08:00' },
    },
  });
});

test('it gives the vault no passkey reads of devices until devices is given the hooks of the vault', () => {
  type PasskeyReads = Pick<VaultOptions, 'isPasskeyLive' | 'hasPasskeyEnded'>;

  const plan = {
    sessionKinds: listSessionKinds(buildMockActors(), false),
    origin: 'https://nixie.example',
    transport: 'http',
  };

  const alone = createDevices(plan);

  const connected = createDevices({
    ...plan,
    passkeyHooks: {
      onAdded: () => Promise.resolve(),
      onEnd: () => Promise.resolve(),
      readNeeds: () => Promise.resolve([]),
    },
  });

  expectTypeOf(alone).not.toExtend<PasskeyReads>();
  expectTypeOf(connected).toExtend<PasskeyReads>();
});
