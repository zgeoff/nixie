import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { seedDamagedEvent } from '@heynixie/spending/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { runHostAction } from '../host/run-host-action.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildJourneyClock } from './build-journey-clock.ts';
import { buildPaidSearch } from './build-paid-search.ts';
import { buildScriptedModels } from './build-scripted-models.ts';
import { writeInstalledStore } from './write-installed-store.ts';

async function setupTest(replies: readonly ScriptedReply[] = []) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-paid-'));
  const held: { nixie: NixieHost | null } = { nixie: null };

  onTestFinished(async () => {
    await held.nixie?.stop({ graceMs: 0 });

    rmSync(folder, { recursive: true, force: true });
  });

  const files = await writeInstalledStore(folder);

  const scripted = buildScriptedProvider(replies);
  const clock = buildJourneyClock(Date.parse('2030-11-04T10:00:00Z'));

  const start = async () => {
    const started = await startTestNixie({
      config: { ...files, homeZone: 'UTC' },
      deps: {
        clock,
        ids: systemIDs,
        log: throwHookFailure,
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
      },
      add: buildPaidSearch(2),
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    held.nixie = started.nixie;

    return started.nixie;
  };

  await start();

  const readNixie = (): NixieHost => {
    invariant(held.nixie !== null, 'nixie runs');

    return held.nixie;
  };

  return {
    scripted,
    readNixie,
    restart: async () => {
      await readNixie().stop({ graceMs: 0 });
      await start();
    },

    // Stops nixie, damages the newest allowance in its store for good, and starts it again.
    damageAllowance: async () => {
      await readNixie().stop({ graceMs: 0 });

      const opened = await openSqliteStore(files.dataPath, { log: throwHookFailure });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      await seedDamagedEvent(opened.store, {
        kind: 'spending.settings-changed',
        projection: 'settings-settings',
      });

      await opened.store.close();

      await start();
    },
    setAllowance: (period: 'day' | 'week' | 'month', dollars: number) =>
      readNixie().you.act('spending.set-allowance', { tool: 'web.search', period, dollars }),
    runSearch: () => readNixie().you.actByName('stall.search', { word: 'plums' }),
    readSpending: async () => {
      const read = await readNixie().you.act('spending.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
  };
}

test("it stops the assistant's paid tool at its allowance, and lets it go once you raise it", async () => {
  const ctx = await setupTest([
    { toolUses: [{ name: 'stall_search', input: { word: 'plums' } }] },
    { text: 'Three stalls sell plums.' },
    { toolUses: [{ name: 'stall_search', input: { word: 'pears' } }] },
    { text: 'The search has no room left.' },
    { toolUses: [{ name: 'stall_search', input: { word: 'pears' } }] },
    { text: 'Three stalls sell pears.' },
  ]);

  const askFor = async (word: string, count: number) => {
    await ctx.readNixie().you.act('conversation.post', { text: `Find ${word}.` });

    await waitFor(() => {
      expect(ctx.scripted.requests).toHaveLength(count);
    });

    const last = ctx.scripted.requests.at(-1)?.messages.at(-1);

    return last?.role === 'result' ? last.text : null;
  };

  await ctx.setAllowance('day', 3);

  const first = await askFor('plums', 2);
  const stopped = await askFor('pears', 4);

  await ctx.setAllowance('day', 4);

  const raised = await askFor('pears', 6);

  expect({ first, stopped, raised }).toStrictEqual({
    first: expect.stringContaining('Three stalls sell plums.'),
    stopped: expect.stringContaining('budget reached: web.search-day. Resets at midnight.'),
    raised: expect.stringContaining('Three stalls sell pears.'),
  });
});

test.each([
  [{ day: 3, week: 90, month: 90 }, 'budget reached: web.search-day. Resets at midnight.'],
  [{ day: 90, week: 3, month: 90 }, 'budget reached: web.search-week. Resets on Monday.'],
  [{ day: 90, week: 90, month: 3 }, 'budget reached: web.search-month. Resets on December 1.'],
  [{ day: 3, week: 3, month: 3 }, 'budget reached: web.search-day. Resets at midnight.'],
])('it names the shortest allowance that a search used up, of %p', async (set, sentence) => {
  const ctx = await setupTest();

  await ctx.setAllowance('day', set.day);
  await ctx.setAllowance('week', set.week);
  await ctx.setAllowance('month', set.month);
  await ctx.runSearch();

  const stopped = await ctx.runSearch();

  expect(stopped).toMatchObject({ kind: 'refused', sentence });
});

test("it sends you to the Spending page when nixie can't read the allowance", async () => {
  const ctx = await setupTest();

  await ctx.setAllowance('day', 3);
  await ctx.damageAllowance();

  const stopped = await ctx.runSearch();

  expect(stopped).toMatchObject({
    kind: 'refused',
    sentence: "nixie can't read the allowance of web.search. The Spending page says what to do.",
  });
});

test('it stops at the same place after a restart', async () => {
  const ctx = await setupTest();

  await ctx.setAllowance('day', 3);
  await ctx.runSearch();
  await ctx.restart();

  const stopped = await ctx.runSearch();
  const read = await ctx.readSpending();

  expect({ kind: stopped.kind, used: read.tools[0]?.used }).toStrictEqual({
    kind: 'refused',
    used: { day: 2, week: 2, month: 2 },
  });
});

test("it counts what each of the conversation's requests cost, and one that reported no use as unpriced", async () => {
  const ctx = await setupTest([
    {
      text: 'Hello.',
      usage: { inputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 500 },
    },
    { fail: { error: 'invalid_request', detail: 'the answer broke off' } },
  ]);

  const you = ctx.readNixie().you;

  await you.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small', effort: 'low' },
  });

  await you.act('conversation.post', { text: 'Hello?' });

  await waitFor(async () => {
    const read = await ctx.readSpending();

    expect(read.models).toMatchObject([{ today: 0.006 }]);
  });

  await you.act('conversation.post', { text: 'Again?' });

  const models = await waitFor(async () => {
    const read = await ctx.readSpending();

    expect(read.models[0]?.unpricedToday).toBe(1);

    return read.models;
  });

  expect(models).toStrictEqual([
    {
      provider: 'shed',
      model: 'orchard-small',
      today: 0.006,
      thisMonth: 0.006,
      unpricedToday: 1,
      unpricedThisMonth: 1,
    },
  ]);
});

test('it lists the tools and the charges for the command on the host', async () => {
  const ctx = await setupTest();

  await ctx.runSearch();

  const hostCommands = ctx.readNixie().hostCommands;

  const answers = [
    await runHostAction(hostCommands, { operation: 'spending.read', input: {} }),
    await runHostAction(hostCommands, {
      operation: 'spending.list-charges',
      input: { tool: 'web.search', period: 'day' },
    }),
    await runHostAction(hostCommands, {
      operation: 'spending.list-charges',
      input: { tool: 'stall.search', period: 'day' },
    }),
  ];

  expect(answers).toMatchObject([
    { kind: 'done', value: { day: '2030-11-04', tools: [{ tool: 'web.search' }, {}, {}, {}] } },
    { kind: 'done', value: { charges: [{ dollars: 2, isCredited: false }], isCut: false } },
    { kind: 'refused', detail: expect.stringContaining('It has web.search, images.draw') },
  ]);
});
