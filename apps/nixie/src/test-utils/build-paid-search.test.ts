import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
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
    runSearch: () => readNixie().you.actByName('stall.search', { word: 'plums' }),
    setDay: (dollars: number | null) =>
      readNixie().you.act('spending.set-allowance', { tool: 'web.search', period: 'day', dollars }),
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

  await ctx.setDay(3);

  const first = await askFor('plums', 2);
  const stopped = await askFor('pears', 4);

  await ctx.setDay(4);

  const raised = await askFor('pears', 6);

  expect({ first, stopped, raised }).toStrictEqual({
    first: expect.stringContaining('Three stalls sell plums.'),
    stopped: expect.stringContaining(
      "Web search has used today's allowance. It works again on 2030-11-05.",
    ),
    raised: expect.stringContaining('Three stalls sell pears.'),
  });
});

test("it says that no new day helps when one search costs more than the day's allowance", async () => {
  const ctx = await setupTest();

  await ctx.setDay(1);

  const stopped = await ctx.runSearch();

  await ctx.setDay(2);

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

test('it stops at the same place after a restart', async () => {
  const ctx = await setupTest();

  await ctx.setDay(3);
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
