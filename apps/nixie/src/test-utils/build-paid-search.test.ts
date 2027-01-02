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
import { readTestChoice } from './read-test-choice.ts';
import { writeScriptedStore } from './write-scripted-store.ts';

async function setupTest(dollars: number | null, replies: readonly ScriptedReply[] = []) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-paid-'));
  const held: { nixie: NixieHost | null } = { nixie: null };

  onTestFinished(async () => {
    await held.nixie?.stop({ graceMs: 0 });

    rmSync(folder, { recursive: true, force: true });
  });

  const files = await writeScriptedStore(folder);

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
      add: buildPaidSearch(dollars),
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
    readSpending: async () => {
      const read = await readNixie().you.act('spending.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },
  };
}

test("it lets the assistant's paid tool go on at any price, and counts each use", async () => {
  const ctx = await setupTest(5000, [
    { toolUses: [{ name: 'stall_search', input: { word: 'plums' } }] },
    { toolUses: [{ name: 'stall_search', input: { word: 'pears' } }] },
    { text: 'Three stalls sell each.' },
  ]);

  await ctx.readNixie().you.act('conversation.post', { text: 'Find plums, then pears.' });

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(3);
  });

  const read = await ctx.readSpending();

  const results = ctx.scripted.requests
    .at(-1)
    ?.messages.flatMap((message) => (message.role === 'result' ? [message.text] : []));

  expect({ results, used: read.tools[0]?.used }).toStrictEqual({
    results: [
      expect.stringContaining('Three stalls sell plums.'),
      expect.stringContaining('Three stalls sell pears.'),
    ],
    used: { day: 10_000, week: 10_000, month: 10_000 },
  });
});

test('it counts a use of an unknown price as unpriced, also after a restart', async () => {
  const ctx = await setupTest(null);

  await ctx.runSearch();
  await ctx.restart();

  const searched = await ctx.runSearch();
  const read = await ctx.readSpending();

  expect({ kind: searched.kind, tool: read.tools[0] }).toStrictEqual({
    kind: 'done',
    tool: {
      tool: 'web.search',
      label: 'Web search',
      used: { day: 0, week: 0, month: 0 },
      unpriced: { day: 2, week: 2, month: 2 },
    },
  });
});

test("it counts what each of the conversation's requests cost, and one that reported no use as unpriced", async () => {
  const ctx = await setupTest(2, [
    {
      text: 'Hello.',
      usage: { inputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 500 },
    },
    { fail: { error: 'invalid_request', detail: 'the answer broke off' } },
  ]);

  const you = ctx.readNixie().you;

  const choice = await readTestChoice(you, 'shed');

  await you.act('models.choose', { conversation: { ...choice, effort: 'low' } });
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
  const ctx = await setupTest(2);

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
