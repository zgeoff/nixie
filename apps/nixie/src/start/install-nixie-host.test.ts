import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { PartReport } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { buildScriptedModels } from '../test-utils/build-scripted-models.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { systemIDs } from './system-ids.ts';
import { startInlineNixie } from './test-utils/start-inline-nixie.ts';

// The first start of a new installation, with one health check whose answer the test sets.
async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-new-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const scripted = buildScriptedProvider();
  const shed: { report: PartReport } = { report: { isReady: true } };

  const started = await startInlineNixie(
    { ...installed, homeZone: 'UTC' },
    {
      clock: buildJourneyClock(Date.parse('2030-11-04T10:00:00Z')),
      ids: systemIDs,
      log: throwHookFailure,
      model: { ...buildScriptedModels(), harness: () => scripted.provider },
      checks: [
        {
          part: 'shed',
          weight: 'advice',
          everyMs: 10,
          check: () => Promise.resolve(shed.report),
        },
      ],
    },
  );

  invariant(started.kind === 'started', () => `the start was refused: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const you = nixie.you;

  const readIssues = async () => {
    const read = await you.act('health.read', {});

    invariant(read.kind === 'done', `the health read ended ${read.kind}`);

    return read.value.issues.map((issue) => issue.text);
  };

  return {
    nixie,
    you,
    shed,
    requests: scripted.requests,
    readIssues,
    readThreads: async () => {
      const listed = await you.act('conversation.list', {});

      invariant(listed.kind === 'done', `the thread list ended ${listed.kind}`);

      return listed.value.items;
    },
  };
}

test('it opens no thread at the first start, and answers each read that a page makes', async () => {
  const ctx = await setupTest();
  const threads = await ctx.readThreads();
  const triggers = await ctx.you.act('threads.list-waits', {});
  const schedules = await ctx.you.act('conversation.list-schedules', {});
  const health = await ctx.you.act('health.read', {});
  const previews = await ctx.nixie.readCurrentPreviews();

  invariant(triggers.kind === 'done', `the trigger list ended ${triggers.kind}`);
  invariant(schedules.kind === 'done', `the schedule list ended ${schedules.kind}`);

  expect({
    threads,
    triggers: triggers.value,
    schedules: schedules.value.items,
    health: health.kind,
    previews,
  }).toStrictEqual({ threads: [], triggers: [], schedules: [], health: 'done', previews: [] });
});

test('it starts and clears a platform issue while there is no thread to tell', async () => {
  const ctx = await setupTest();

  ctx.shed.report = {
    isReady: false,
    issues: [{ key: 'door', text: 'The shed door is open.', needsUser: true }],
  };

  await waitFor(async () => {
    const issues = await ctx.readIssues();

    expect(issues).toStrictEqual(['The shed door is open.']);
  });

  ctx.shed.report = { isReady: true };

  await waitFor(async () => {
    const issues = await ctx.readIssues();

    expect(issues).toStrictEqual([]);
  });

  const status = await ctx.you.act('kernel.status', {});
  const threads = await ctx.readThreads();

  invariant(status.kind === 'done', `the status read ended ${status.kind}`);

  expect({ failing: status.value.failing, threads, requests: ctx.requests }).toStrictEqual({
    failing: [],
    threads: [],
    requests: [],
  });
});
