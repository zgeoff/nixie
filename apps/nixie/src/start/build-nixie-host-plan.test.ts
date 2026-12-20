import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalKeyRing } from '@heynixie/events';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { buildNixieHostPlan } from './build-nixie-host-plan.ts';
import { systemIDs } from './system-ids.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-plan-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = await openSqliteStore(join(folder, 'nixie.db'), {
    onCommitHookError: (error) => {
      throw error;
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);
  onTestFinished(() => opened.store.close());

  return {
    build: () => {
      const built = buildNixieHostPlan(
        opened.store,
        openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 3)),
        { zone: 'UTC' },
        { clock: systemClock, ids: systemIDs },
      );

      onTestFinished(() => built.closeSearch());

      return built;
    },
  };
}

test('it keeps what each action returned for a year', async () => {
  const ctx = await setupTest();

  const built = ctx.build();

  expect(built.plan.resultsKeptMs).toBe(31_536_000_000);
});

test('it turns on the timers service, so reminders and jobs fire with no timer code in the app', async () => {
  const ctx = await setupTest();

  const built = ctx.build();

  expect(built.plan.services?.map((service) => service.key)).toStrictEqual(['timers']);
});

test('it gives the conversation the activity, and never the value of a past result', async () => {
  const ctx = await setupTest();

  const built = ctx.build();

  const conversation = new Set<string>(built.built.assistant.reach);

  expect({
    conversation: ['kernel.activity', 'kernel.result'].map((operation) =>
      conversation.has(operation),
    ),
    tasks: ['kernel.activity', 'kernel.result'].map((operation) => built.operations.has(operation)),
  }).toStrictEqual({ conversation: [true, false], tasks: [false, false] });
});
