import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { readErrorStatus } from '@heynixie/contract';
import { manualClock } from '@heynixie/kernel/test-utils';
import { toSettledResult } from '@zgeoff/std';
import { STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import { createTestStack } from '../create-test-stack.ts';
import { buildNixieBeforeAgents } from './build-nixie-before-agents.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import type { UpgradeNixiePlan } from './start-upgrade-nixie.ts';
import { writeOldStore } from './write-old-store.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-upgrade-start-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeOldStore(folder);

  return {
    start: async (plan: Pick<UpgradeNixiePlan, 'buildNixie'>) => {
      const started = await startUpgradeNixie({
        ...plan,
        store,
        clock: manualClock(STORY_START_MS),
        ids: systemIDs,
        provider: buildScriptedProvider().provider,
      });

      stack.defer(started.stop);

      return started;
    },
  };
}

test("it starts today's nixie when the plan names no other, and answers a signed-in device", async () => {
  const ctx = await setupTest();
  const started = await ctx.start({});
  const session = await signInDevice(started.nixie, 'Old phone');
  const listed = await started.connect(session.token).act('agents.list', {});

  expect(listed.kind).toBe('done');
});

test('it starts the nixie of the plan', async () => {
  const ctx = await setupTest();
  const started = await ctx.start({ buildNixie: buildNixieBeforeAgents });
  const session = await signInDevice(started.nixie, 'Old phone');
  const listed = await started.connect(session.token).act('agents.list', {});

  expect(listed).toStrictEqual({ kind: 'unreachable', operation: 'agents.list' });
});

test('it refuses a client whose token no device has', async () => {
  const ctx = await setupTest();
  const started = await ctx.start({});
  const refused = await toSettledResult(started.connect('no-such-token').act('kernel.status', {}));

  expect(refused.status === 'rejected' && readErrorStatus(refused.reason)).toBe(401);
});
