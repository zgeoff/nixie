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

    // Stops nixie, damages the newest charge in its store for good, and starts it again.
    loseCharge: async () => {
      await readNixie().stop({ graceMs: 0 });

      const opened = await openSqliteStore(files.dataPath, { log: throwHookFailure });

      invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

      await seedDamagedEvent(opened.store, { kind: 'spending.charged', projection: 'charges' });

      await opened.store.close();

      await start();
    },
    advance: clock.advance,
    setAllowance: (period: 'day' | 'week' | 'month', dollars: number | null) =>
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
    stopped: expect.stringContaining(
      'Web search has stopped until 5 November, because of its allowance for the day. The Spending page says more.',
    ),
    raised: expect.stringContaining('Three stalls sell pears.'),
  });
});

test("it says that no new day helps when one search costs more than the day's allowance", async () => {
  const ctx = await setupTest();

  await ctx.setAllowance('day', 1);

  const stopped = await ctx.runSearch();

  await ctx.setAllowance('day', 2);

  const raised = await ctx.runSearch();

  expect([stopped, raised]).toMatchObject([
    {
      kind: 'refused',
      sentence:
        "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do.",
    },
    { kind: 'done' },
  ]);
});

test.each([
  ['day', { day: 3, week: null, month: null }, '5 November'],
  ['week', { day: null, week: 3, month: null }, '11 November'],
  ['month', { day: null, week: null, month: 3 }, '1 December'],
] as const)('it names the allowance for a %s that a search used up', async (period, set, until) => {
  const ctx = await setupTest();

  await ctx.setAllowance('day', set.day);
  await ctx.setAllowance('week', set.week);
  await ctx.setAllowance('month', set.month);
  await ctx.runSearch();

  const stopped = await ctx.runSearch();

  expect(stopped).toMatchObject({
    kind: 'refused',
    sentence: `Web search has stopped until ${until}, because of its allowance for the ${period}. The Spending page says more.`,
  });
});

test('it names the year of a day that falls in the next one', async () => {
  const ctx = await setupTest();

  ctx.advance(40 * 24 * 60 * 60_000);

  await ctx.setAllowance('day', null);
  await ctx.setAllowance('month', 3);
  await ctx.runSearch();

  const stopped = await ctx.runSearch();

  expect(stopped).toMatchObject({
    sentence:
      'Web search has stopped until 1 January 2031, because of its allowance for the month. The Spending page says more.',
  });
});

test('it says that a tool has stopped, and never that its allowance is used, while it waits after a lost charge', async () => {
  const ctx = await setupTest();

  await ctx.runSearch();
  await ctx.loseCharge();
  await ctx.setAllowance('day', 5);

  const month = await ctx.runSearch();

  await ctx.setAllowance('month', null);

  const day = await ctx.runSearch();

  expect([month, day]).toMatchObject([
    {
      kind: 'refused',
      sentence:
        'Web search has stopped until 1 December, because of its allowance for the month. The Spending page says more.',
    },
    {
      kind: 'refused',
      sentence:
        'Web search has stopped until 8 November, because of its allowance for the day. The Spending page says more.',
    },
  ]);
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
