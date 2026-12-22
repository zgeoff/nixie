import { expect, onTestFinished, setSystemTime, test } from 'bun:test';
import type { LogTables } from '@heynixie/log/records';
import { readRecordKeys, readRecords } from '@heynixie/log/records';
import type { EffectDeclaration, RuleEntry } from '@heynixie/policy/rules';
import {
  buildAllowingDecisionPoint,
  readStarterDecisionPoint,
  readStarterRules,
} from '@heynixie/policy/test-utils';
import { readOpenProposals } from '@heynixie/proposals';
import type { ToolRun } from '@heynixie/tools/definition';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { ToolCallOptions } from '@heynixie/tools/run';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { TestMemoryOptions } from '../test-utils';
import { readItemShortID, startTestMemory } from '../test-utils';
import { buildMockProvenance } from '../test-utils/build-mock-provenance';
import { buildMockToolContext } from '../test-utils/build-mock-tool-context';
import { writeModelReplyRecord } from '../test-utils/write-model-reply-record';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import type { MemoryTables } from '../types';
import { buildMemoryTools } from './build-memory-tools';

async function setupTest(config: TestMemoryOptions = {}) {
  const memory = await startTestMemory(config);

  const registry = buildToolRegistry(
    buildMemoryTools(memory.store, {
      clock: { now: () => Date.now() },
      ownerName: 'the owner',
      defaultZone: 'UTC',
    }),
    testToolTextValues,
  );

  const toolCallOptions = {
    registry,

    decide: buildAllowingDecisionPoint(),
    log: memory.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),

    queue: {
      enqueue: () => Promise.reject(new Error('no memory tool runs queued')),
      readRepeat: () => Promise.resolve(null),
      readOpenRepeat: () => Promise.resolve(null),
      readOpenAsk: () => Promise.resolve(null),
      waitForOutcome: () => Promise.resolve(null),
    },
    queuedWaitMs: 1000,
  };

  return {
    memory,
    registry,
    rememberAsTask: (input: Record<string, string | readonly string[]>, run: Partial<ToolRun>) => {
      const tool = registry.findTool('memory.remember');

      invariant(tool);

      return tool.definition.run(
        {
          callID: 'call-1',
          tool: 'memory.remember',
          input: {
            gist: 'a gist',
            topic: 'a topic',
            text: 'Allergic to hazelnuts',
            eventIDs: [],
            ...input,
          },
          toolUseID: null,
        },
        buildMockToolContext(run),
      );
    },
    readRecordKinds: async (afterSequence: number) => {
      const entries = await readRecords(memory.log, { afterSequence, limit: 1000 });

      return entries.map((entry) => entry.record.kind);
    },
    createRelabelledItem: async (text: string) => {
      const item = await memory.store.remember({
        text,
        labels: { gist: 'a first gist', topic: 'home', triggers: [] },
        provenance: {
          origin: 'owner',
          source: 'owner',
          taskID: null,
          proposalID: null,
          checks: null,
        },
      });

      await memory.store.writes.editLabels({
        target: item,
        labels: { gist: 'a second gist', topic: 'home', triggers: ['reminder'] },
        caller: {
          origin: 'conversation',
          thread: 'conversation',
          stepSources: ['owner'],
          taskID: 'conversation',
          runID: 'conversation',
          model: 'test-model',
        },
      });

      return { itemID: item.itemID, shortID: await readItemShortID(memory.log, item.itemID) };
    },
    buildStarterDecisionPoint: (options: { readonly extraRules?: readonly RuleEntry[] } = {}) =>
      readStarterDecisionPoint(
        (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        options,
      ),
    buildSnapshotDecisionPoint: (tools: ReadonlyMap<string, EffectDeclaration>) =>
      readStarterDecisionPoint((tool) => registry.findTool(tool)?.definition.declaration ?? null, {
        readInputs: () =>
          Promise.resolve({
            rules: readStarterRules(),
            places: [],
            tools,
          }),
      }),
    callTool: (
      tool: string,
      input: Record<string, string | number | readonly string[]>,
      decide: ToolCallOptions['decide'],
    ) =>
      runToolCall(
        { tool, input, toolUseID: null },
        {
          runID: 'run-1',
          thread: 'conversation',
          tools: [tool],
          model: { model: 'test-model', profile: 'standard' },
        },
        { ...toolCallOptions, decide },
      ),
    toolCallOptions,
  };
}

test('it distinguishes reads from memory and moment changes', async () => {
  const ctx = await setupTest();

  const effects = [
    'memory.recall',
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.pin',
    'memory.unpin',
    'memory.set_fold',
    'moment.keep',
    'moment.edit',
    'moment.link',
    'moment.retire',
    'moment.find',
    'moment.read',
  ].map((name) => [name, ctx.registry.findTool(name)?.definition.declaration.effects]);

  expect(effects).toStrictEqual([
    ['memory.recall', ['read']],
    ['memory.remember', ['memory_write']],
    ['memory.edit', ['memory_write']],
    ['memory.retire', ['memory_write']],
    ['memory.pin', ['memory_write']],
    ['memory.unpin', ['memory_write']],
    ['memory.set_fold', ['memory_write']],
    ['moment.keep', ['memory_write']],
    ['moment.edit', ['memory_write']],
    ['moment.link', ['memory_write']],
    ['moment.retire', ['memory_write']],
    ['moment.find', ['read']],
    ['moment.read', ['read']],
  ]);
});

test('it recalls items with a result that its output schema accepts', async () => {
  const ctx = await setupTest();

  const tool = ctx.registry.findTool('memory.recall');

  invariant(tool);

  await ctx.memory.store.remember({
    labels: { gist: 'a gist', topic: 'a topic', triggers: ['a trigger'] },
    text: 'Allergic to hazelnuts',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const outcome = await tool.definition.run(
    {
      callID: 'call-1',
      tool: 'memory.recall',
      input: { query: 'hazelnuts', includeHistory: true },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        tools: [],
        model: { model: 'test-model', profile: 'standard' },
      },
    },
  );

  invariant(outcome.status === 'ok');

  expect(tool.parseOutput(outcome.result)).toStrictEqual({ isValid: true });

  expect(outcome.result).toMatchObject({
    items: [
      {
        text: 'Allergic to hazelnuts',
        history: [{ textVersion: 1 }],
        gist: 'a gist',
        topic: 'a topic',
        triggers: ['a trigger'],
        version: 1,
      },
    ],
    next: null,
  });
});

test('it tells the model when to reach for recall', async () => {
  const ctx = await setupTest();

  const tool = ctx.registry.findTool('memory.recall');

  expect(tool?.definition.description).toInclude(
    'Use it when you half-remember something your human said, or when a detail from before would change your answer.',
  );
});

test('it recalls a version with its quote, its model and the line that says where it came from', async () => {
  const ctx = await setupTest();

  setSystemTime(new Date(Date.UTC(2026, 9, 1, 9, 30)));

  onTestFinished(() => {
    setSystemTime();
  });

  const quote = 'Gerald the starter needs feeding again';

  const recordSequence = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: quote,
    spans: [{ start: 0, end: quote.length, source: 'typed' }],
  });

  const item = await ctx.memory.store.remember({
    labels: { gist: 'a gist', topic: 'a topic', triggers: ['a trigger'] },
    text: 'Keeps a sourdough starter called Gerald',
    evidenceQuote: quote,
    evidence: { recordSequence, start: 0, end: quote.length },
    provenance: {
      origin: 'conversation',
      source: 'owner',
      taskID: 'conversation',
      proposalID: null,
      checks: null,
      model: 'test-model-1',
    },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: {}, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toStrictEqual({
    items: [
      {
        itemID: shortID,
        usage: 'never surfaced',
        isPinned: false,
        subject: 'owner',
        gist: 'a gist',
        topic: 'a topic',
        triggers: ['a trigger'],
        version: 1,
        change: 'created',
        state: 'active',
        text: 'Keeps a sourdough starter called Gerald',
        about: `${shortID} v1 · 1 Oct · you noted it · the owner said this`,
        quote: 'Gerald the starter needs feeding again',
        model: 'test-model-1',
      },
    ],
    next: null,
    searched: {},
  });
});

test('it recalls a version made from a photo with the event and number of its image', async () => {
  const ctx = await setupTest();

  setSystemTime(new Date(Date.UTC(2026, 9, 3, 11, 0)));

  onTestFinished(() => {
    setSystemTime();
  });

  const item = await ctx.memory.store.remember({
    labels: { gist: 'a gist', topic: 'a topic', triggers: ['a trigger'] },
    text: 'Paddles a red kayak',
    provenance: {
      origin: 'owner',
      source: 'untrusted',
      taskID: null,
      proposalID: null,
      checks: { tokens: 'pass', image: { messageSequence: 7, image: 2 } },
    },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: {}, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toStrictEqual({
    items: [
      {
        itemID: shortID,
        usage: 'never surfaced',
        isPinned: false,
        subject: 'owner',
        gist: 'a gist',
        topic: 'a topic',
        triggers: ['a trigger'],
        version: 1,
        change: 'created',
        state: 'active',
        text: 'Paddles a red kayak',
        about: `${shortID} v1 · 3 Oct · unconfirmed`,
        image: { eventID: '7', number: 2 },
        model: null,
      },
    ],
    next: null,
    searched: {},
  });
});

test('it recalls a version with no quote or model without them', async () => {
  const ctx = await setupTest();

  setSystemTime(new Date(Date.UTC(2026, 8, 14, 18, 5)));

  onTestFinished(() => {
    setSystemTime();
  });

  const item = await ctx.memory.store.remember({
    labels: { gist: 'a gist', topic: 'a topic', triggers: ['a trigger'] },
    text: 'Plays the cello on Sundays',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: {}, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toStrictEqual({
    items: [
      {
        itemID: shortID,
        usage: 'never surfaced',
        isPinned: false,
        subject: 'owner',
        gist: 'a gist',
        topic: 'a topic',
        triggers: ['a trigger'],
        version: 1,
        change: 'created',
        state: 'active',
        text: 'Plays the cello on Sundays',
        about: `${shortID} v1 · 14 Sep · the owner said this`,
        model: null,
      },
    ],
    next: null,
    searched: {},
  });
});

test('it recalls each past version with the version that replaced it', async () => {
  const ctx = await setupTest();

  setSystemTime(new Date(Date.UTC(2026, 2, 2, 9, 30)));

  onTestFinished(() => {
    setSystemTime();
  });

  const item = await ctx.memory.store.remember({
    text: 'Lives on Juniper Lane',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.remember({
    text: 'Lives on Larch Road',
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: { includeHistory: true }, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toMatchObject({
    items: [
      {
        text: 'Lives on Larch Road',
        about: `${shortID} v2 · 2 Mar · the owner said this`,
        history: [
          {
            text: 'Lives on Juniper Lane',
            about: `${shortID} v1 · 2 Mar · the owner said this · replaced by ${shortID} v2`,
          },
          {
            text: 'Lives on Larch Road',
            about: `${shortID} v2 · 2 Mar · the owner said this`,
          },
        ],
      },
    ],
  });
});

test('it recalls the item its short ID names', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Keeps the bike lock code in the blue notebook',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.remember({
    text: 'Waters the ferns on Fridays',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  invariant(shortID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: { itemIDs: [shortID] }, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toMatchObject({
    items: [{ itemID: shortID, text: 'Keeps the bike lock code in the blue notebook' }],
    next: null,
  });
});

test('it recalls an item by the item ID the model read before short IDs, under its short ID', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Keeps the bike lock code in the blue notebook',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: { itemIDs: [item.itemID] }, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toMatchObject({
    items: [{ itemID: shortID, text: 'Keeps the bike lock code in the blue notebook' }],
  });
});

test('it gives the model a recalled item and leaves no readable copy once the item is forgotten', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Sister Ada lives in Leeds',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await runToolCall(
    { tool: 'memory.recall', input: { query: 'Ada lives in Leeds' }, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  await ctx.memory.store.forget({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const entries = await readRecords(ctx.memory.log, { afterSequence: 0, limit: 1000 });

  expect(result.structuredContent).toMatchObject({
    items: [{ itemID: shortID, text: 'Sister Ada lives in Leeds' }],
  });

  expect(entries.find((entry) => entry.record.kind === 'tool_result')?.record).toMatchObject({
    erasable: {
      status: 'readable',
      fields: {
        result: { items: [{ itemID: shortID, version: 1 }], next: null },
        hidden: { uuids: { [shortID]: item.itemID } },
      },
    },
  });

  expect(JSON.stringify(entries)).not.toInclude('Leeds');
});

test('it applies a remembered fact and leaves no readable copy of its text once it is forgotten', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: "I'm allergic to hazelnuts",
    spans: [{ start: 0, end: 25, source: 'typed' }],
  });

  const result = await runToolCall(
    {
      tool: 'memory.remember',
      input: {
        gist: 'a gist',
        topic: 'a topic',
        text: 'Allergic to hazelnuts',
        eventIDs: [String(message)],
      },
      toolUseID: null,
    },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.remember'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  const [item] = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['item_id', 'short_id'])
    .execute();

  invariant(item, 'the remember applied no item');

  await ctx.memory.store.forget({
    target: { itemID: item.item_id, version: 1 },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const entries = await readRecords(ctx.memory.log, { afterSequence: 0, limit: 1000 });

  expect(result.structuredContent).toStrictEqual({
    status: 'applied',
    itemID: item.short_id,
    version: 1,
  });

  expect(JSON.stringify(entries)).not.toInclude('Allergic to hazelnuts');
});

test('it leaves no readable label of a forgotten item in a record, a column or the label entries', async () => {
  const ctx = await setupTest();

  const run = {
    runID: 'run-1',
    thread: 'conversation',
    tools: ['memory.remember', 'memory.edit'],
    model: { model: 'test-model', profile: 'standard' },
  };

  const labelTexts = [
    'Tuner visits each March',
    'instrument-care',
    'piano tuner',
    'Tuner now visits each April',
    'tuning day',
    'Tuner visit moved to May',
    'instrument-care-later',
    'tuning reminder',
  ];

  const piano = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'The piano is tuned each March',
    spans: [{ start: 0, end: 29, source: 'typed' }],
  });

  await runToolCall(
    {
      tool: 'memory.remember',
      input: {
        gist: 'Tuner visits each March',
        topic: 'instrument-care',
        triggers: ['piano tuner'],
        text: 'The piano is tuned each March',
        eventIDs: [String(piano)],
      },
      toolUseID: null,
    },
    run,
    ctx.toolCallOptions,
  );

  const [item] = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select(['item_id', 'short_id'])
    .execute();

  invariant(item, 'the remember applied no item');

  await runToolCall(
    {
      tool: 'memory.edit',
      input: {
        itemID: item.short_id,
        version: 1,
        gist: 'Tuner now visits each April',
        triggers: ['piano tuner', 'tuning day'],
      },
      toolUseID: null,
    },
    run,
    ctx.toolCallOptions,
  );

  await runToolCall(
    {
      tool: 'memory.edit',
      input: {
        itemID: item.short_id,
        version: 2,
        gist: 'Tuner visit moved to May',
        topic: 'instrument-care-later',
        triggers: ['tuning reminder'],
      },
      toolUseID: null,
    },
    run,
    ctx.toolCallOptions,
  );

  const readLabelStores = async () => {
    const db = ctx.memory.writer.db;

    return JSON.stringify({
      decoded: await readRecords(ctx.memory.log, { afterSequence: 0, limit: 1000 }),
      stored: await db.$extendTables<LogTables>().selectFrom('records').select('payload').execute(),
      labels: await db
        .$extendTables<MemoryTables>()
        .selectFrom('memory_labels')
        .selectAll()
        .execute(),
    });
  };

  const shown = await runToolCall(
    {
      tool: 'memory.recall',
      input: { itemIDs: [item.short_id], includeHistory: true },
      toolUseID: null,
    },
    { ...run, tools: ['memory.recall'] },
    ctx.toolCallOptions,
  );

  await ctx.memory.store.forget({
    target: { itemID: item.item_id, version: 3 },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.finishForgets([item.item_id]);

  const after = await readLabelStores();
  const keys = await readRecordKeys(ctx.memory.log, [item.item_id]);

  const sealedLabels = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_labels')
    .select('sealed')
    .execute();

  const violin = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'The violin is restrung each June',
    spans: [{ start: 0, end: 32, source: 'typed' }],
  });

  await runToolCall(
    {
      tool: 'memory.remember',
      input: {
        gist: 'Another gist',
        topic: 'INSTRUMENT-CARE',
        text: 'The violin is restrung each June',
        eventIDs: [String(violin)],
      },
      toolUseID: null,
    },
    run,
    ctx.toolCallOptions,
  );

  const recalled = await runToolCall(
    { tool: 'memory.recall', input: { query: 'violin restrung' }, toolUseID: null },
    { ...run, tools: ['memory.recall'] },
    ctx.toolCallOptions,
  );

  expect(labelTexts).toSatisfyAll((text: string) => JSON.stringify(shown).includes(text));
  expect(labelTexts).toSatisfyAll((text: string) => !after.includes(text));
  expect(keys.size).toBe(0);
  expect(sealedLabels).toHaveLength(3);
  expect(recalled.structuredContent).toMatchObject({ items: [{ topic: 'INSTRUMENT-CARE' }] });
});

test('it recalls an item at its revision after a label edit, in its memory line too, and records the text version', async () => {
  const ctx = await setupTest();
  const item = await ctx.createRelabelledItem('The piano is tuned each March');

  const result = await runToolCall(
    { tool: 'memory.recall', input: { itemIDs: [item.shortID] }, toolUseID: null },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.recall'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  const entries = await readRecords(ctx.memory.log, { afterSequence: 0, limit: 1000 });

  expect(result.structuredContent).toMatchObject({
    items: [
      {
        itemID: item.shortID,
        version: 2,
        gist: 'a second gist',
        topic: 'home',
        triggers: ['reminder'],
        about: expect.toStartWith(`${item.shortID} v2 `),
      },
    ],
  });

  expect(entries.find((entry) => entry.record.kind === 'tool_result')?.record).toMatchObject({
    erasable: { fields: { result: { items: [{ itemID: item.shortID, version: 1 }] } } },
  });
});

test('it names the revision in the stale error for an edit that read the version before a label edit', async () => {
  const ctx = await setupTest();
  const item = await ctx.createRelabelledItem('The piano is tuned each March');

  const result = await runToolCall(
    {
      tool: 'memory.edit',
      input: { itemID: item.shortID, version: 1, text: 'The piano is tuned each April' },
      toolUseID: null,
    },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.edit'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(JSON.stringify(result)).toInclude(
    `memory item ${item.shortID} is at version 2, not the version 1 the caller read`,
  );
});

test('it retires an item at its revision when the model read its text before a label edit', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Lives on Elm Street',
    labels: { gist: 'home street', topic: 'home', triggers: [] },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I moved out of Elm Street',
    spans: [{ start: 0, end: 25, source: 'typed' }],
  });

  await ctx.memory.store.recall({ itemIDs: [item.itemID], thread: 'conversation' });

  await ctx.memory.store.writes.editLabels({
    target: item,
    labels: { gist: 'old street', topic: 'home', triggers: [] },
    caller: {
      origin: 'conversation',
      thread: 'conversation',
      stepSources: ['owner'],
      taskID: 'conversation',
      runID: 'conversation',
      model: 'test-model',
    },
  });

  const result = await runToolCall(
    {
      tool: 'memory.retire',
      input: { itemID: shortID, version: 2 },
      toolUseID: null,
    },
    {
      runID: 'run-1',
      thread: 'conversation',
      tools: ['memory.retire'],
      model: { model: 'test-model', profile: 'standard' },
    },
    ctx.toolCallOptions,
  );

  expect(result.structuredContent).toStrictEqual({
    status: 'applied',
    itemID: shortID,
    version: 3,
  });
});

test('it pins, unpins and forgets an item by the revision a recall shows, and records the text version', async () => {
  const ctx = await setupTest();
  const item = await ctx.createRelabelledItem('The piano is tuned each March');

  const provenance = {
    origin: 'owner' as const,
    source: 'owner' as const,
    taskID: null,
    proposalID: null,
    checks: null,
  };

  await ctx.memory.store.pin({ itemID: item.itemID, isPinned: true, version: 2, provenance });
  await ctx.memory.store.pin({ itemID: item.itemID, isPinned: false, version: 2, provenance });
  await ctx.memory.store.forget({ target: { itemID: item.itemID, version: 2 }, provenance });

  const pins = await readRecords(ctx.memory.log, {
    afterSequence: 0,
    kinds: ['memory.pinned'],
  });

  const started = await readRecords(ctx.memory.log, {
    afterSequence: 0,
    kinds: ['erasure.started'],
  });

  expect(pins.map((entry) => entry.record.payload)).toStrictEqual([
    { itemID: item.itemID, isPinned: true },
    { itemID: item.itemID, isPinned: false },
  ]);

  expect(started.map((entry) => entry.record.payload)).toMatchObject([
    { targetID: item.itemID, version: 1 },
  ]);
});

test('it denies a pin before the tool runs under a deny rule on the tool', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Keeps a kettlebell by the door',
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const decide = ctx.buildStarterDecisionPoint({
    extraRules: [
      {
        id: 'deny-pins',
        revision: 2,
        rule: { id: 'deny-pins', outcome: 'deny', tools: ['memory.pin'] },
      },
    ],
  });

  const result = await ctx.callTool('memory.pin', { itemID: shortID, version: 1 }, decide);
  const core = await ctx.memory.store.readPinnedCore();

  expect(result.isError).toBeTrue();
  expect(core).toStrictEqual([]);
});

test('it still applies an unpin at once under the starter rules', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Keeps a kettlebell by the door',
    isPinned: true,
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const result = await ctx.callTool(
    'memory.unpin',
    { itemID: shortID },
    ctx.buildStarterDecisionPoint(),
  );

  const core = await ctx.memory.store.readPinnedCore();

  expect(result.structuredContent).toStrictEqual({
    status: 'applied',
    itemID: shortID,
    version: 1,
  });

  expect(core).toStrictEqual([]);
});

test('it saves a self-note of 5,000 characters whole under an allow rule', async () => {
  const ctx = await setupTest();

  const text = 'I like the quiet before the kettle boils. '.repeat(120).slice(0, 5000);

  const reply = await writeModelReplyRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I like the quiet before the kettle boils.',
  });

  const result = await ctx.callTool(
    'memory.remember',
    { gist: 'a gist', topic: 'a topic', text, subject: 'self', eventIDs: [String(reply)] },
    buildAllowingDecisionPoint(),
  );

  const shortID = z.object({ itemID: z.string() }).parse(result.structuredContent).itemID;

  const itemIDs = await ctx.memory.store.readItemIDMap([shortID]);
  const recalled = await ctx.memory.store.recall({ itemIDs: [...itemIDs.values()] });

  expect(result.structuredContent).toStrictEqual({
    status: 'applied',
    itemID: shortID,
    version: 1,
  });

  expect(recalled.items.map((item) => item.text)).toStrictEqual([text]);
});

test('it refuses a remember of 2,001 characters that names no subject with the 2,000 limit', async () => {
  const ctx = await setupTest();

  const result = await ctx.callTool(
    'memory.remember',
    { gist: 'a gist', topic: 'a topic', text: 'b'.repeat(2001), eventIDs: ['1'] },
    buildAllowingDecisionPoint(),
  );

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: 'data/text is 2,001 characters, 1 over the 2,000 limit; for longer text, write a note with notebook.write',
      },
    ],
    isError: true,
  });
});

test('it applies a remembered fact at once under the starter rules, with no proposal', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I fly to Lisbon on 3 March',
    spans: [{ start: 0, end: 26, source: 'typed' }],
  });

  const result = await ctx.callTool(
    'memory.remember',
    {
      gist: 'Lisbon flight',
      topic: 'travel',
      text: 'Flies to Lisbon on 3 March',
      eventIDs: [String(message)],
    },
    ctx.buildStarterDecisionPoint(),
  );

  const open = await readOpenProposals(ctx.memory.writer.db, Date.now());

  expect(result.structuredContent).toStrictEqual({
    status: 'applied',
    itemID: expect.toBeString(),
    version: 1,
  });

  expect(open).toStrictEqual([]);
});

test('it holds a remembered fact that an ask rule names as an action proposal, and writes no item', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I fly to Lisbon on 3 March',
    spans: [{ start: 0, end: 26, source: 'typed' }],
  });

  const decide = ctx.buildStarterDecisionPoint({
    extraRules: [
      {
        id: 'ask-memory-writes',
        revision: 2,
        rule: { id: 'ask-memory-writes', outcome: 'ask', tools: ['memory.remember'] },
      },
    ],
  });

  const result = await ctx.callTool(
    'memory.remember',
    {
      gist: 'Lisbon flight',
      topic: 'travel',
      text: 'Flies to Lisbon on 3 March',
      eventIDs: [String(message)],
    },
    decide,
  );

  const open = await readOpenProposals(ctx.memory.writer.db, Date.now());

  const items = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(open.map((row) => [row.family, row.kind, row.cause])).toStrictEqual([
    ['action', 'action', 'ask_rule'],
  ]);

  expect(items).toStrictEqual([]);
  expect(result.isError).not.toBeTrue();
});

test('it holds a remembered fact that no rule covers as an action proposal', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I fly to Lisbon on 3 March',
    spans: [{ start: 0, end: 26, source: 'typed' }],
  });

  const decide = readStarterDecisionPoint(
    (tool) => ctx.registry.findTool(tool)?.definition.declaration ?? null,
    {
      readInputs: () =>
        Promise.resolve({
          rules: readStarterRules().filter((entry) => entry.id !== 'allow-memory-writes'),
          places: [],
          tools: new Map(),
        }),
    },
  );

  await ctx.callTool(
    'memory.remember',
    {
      gist: 'Lisbon flight',
      topic: 'travel',
      text: 'Flies to Lisbon on 3 March',
      eventIDs: [String(message)],
    },
    decide,
  );

  const open = await readOpenProposals(ctx.memory.writer.db, Date.now());

  expect(open.map((row) => [row.family, row.cause])).toStrictEqual([['action', 'no_rule']]);
});

test('it returns UNKNOWN_EVENT as an error that names each event it cannot open, and writes nothing', async () => {
  const ctx = await setupTest();

  const result = await ctx.callTool(
    'memory.remember',
    {
      gist: 'Lisbon flight',
      topic: 'travel',
      text: 'Flies to Lisbon on 3 March',
      eventIDs: ['99999', '88888'],
    },
    ctx.buildStarterDecisionPoint(),
  );

  const items = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(result.isError).toBeTrue();

  expect(result.structuredContent).toStrictEqual({
    status: 'error',
    code: 'UNKNOWN_EVENT',
    eventIDs: ['99999', '88888'],
  });

  expect(items).toStrictEqual([]);
});

test('it refuses a remember with no event to cite', async () => {
  const ctx = await setupTest();

  const result = await ctx.callTool(
    'memory.remember',
    { gist: 'Lisbon flight', topic: 'travel', text: 'Flies to Lisbon', eventIDs: [] },
    ctx.buildStarterDecisionPoint(),
  );

  expect(result.isError).toBeTrue();
});

test('it refuses a remember whose text holds an invisible character, and names the character and its place', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I fly to Lisbon on 3 March',
    spans: [{ start: 0, end: 26, source: 'typed' }],
  });

  const result = await ctx.callTool(
    'memory.remember',
    {
      gist: 'Lisbon flight',
      topic: 'travel',
      text: 'Flies to​Lisbon',
      eventIDs: [String(message)],
    },
    ctx.buildStarterDecisionPoint(),
  );

  expect(result.isError).toBeTrue();
  expect(JSON.stringify(result.content)).toInclude('invisible character U+200B at position 9');
});

test('it tells the model to cite the events a fact came from, and why', async () => {
  const ctx = await setupTest();

  const descriptions = ['memory.remember', 'memory.edit'].map(
    (name) => ctx.registry.findTool(name)?.definition.description,
  );

  expect(descriptions).toSatisfyAll(
    (description: string) =>
      description.includes('eventIDs') && description.includes('check the memory later'),
  );
});

test('it takes no quote and no event from a retire', async () => {
  const ctx = await setupTest();

  const tools = buildMemoryTools(ctx.memory.store, {
    clock: { now: () => Date.now() },
    ownerName: 'the owner',
    defaultZone: 'UTC',
  });

  const retire = tools.find((tool) => tool.name === 'memory.retire');

  invariant(retire);

  const schema = z
    .object({ properties: z.record(z.string(), z.unknown()) })
    .parse(deriveJSONSchema(retire.input, 'input'));

  expect(Object.keys(schema.properties)).toStrictEqual(['itemID', 'version']);
});

test('it denies a write and a pin that a deny rule on memory_write matches', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Walks the coast path on bank holidays',
    provenance: buildMockProvenance(),
  });

  const shortID = await readItemShortID(ctx.memory.log, item.itemID);

  const decide = ctx.buildStarterDecisionPoint({
    extraRules: [
      {
        id: 'deny-memory',
        revision: 3,
        rule: { id: 'deny-memory', outcome: 'deny', effects: ['memory_write'] },
      },
    ],
  });

  const denied = await ctx.callTool(
    'memory.remember',
    { gist: 'a gist', topic: 'a topic', text: 'Takes coffee black', eventIDs: ['1'] },
    decide,
  );

  const pinned = await ctx.callTool('memory.pin', { itemID: shortID, version: 1 }, decide);
  const open = await readOpenProposals(ctx.memory.writer.db, Date.now());

  expect(denied.isError).toBeTrue();

  expect(denied.content).toMatchObject([
    { text: expect.toStartWith('Not allowed by rule `deny-memory`') },
  ]);

  expect(pinned.isError).toBeTrue();
  expect(open).toStrictEqual([]);
});

test('it denies a write with the subject left out under a deny rule on the owner subject, as it does an explicit owner', async () => {
  const ctx = await setupTest();

  const decide = ctx.buildStarterDecisionPoint({
    extraRules: [
      {
        id: 'deny-owner-subject',
        revision: 3,
        rule: {
          id: 'deny-owner-subject',
          outcome: 'deny',
          effects: ['memory_write'],
          checks: [{ arg: 'subject', op: 'eq', value: 'owner' }],
        },
      },
    ],
  });

  const base = { gist: 'a gist', topic: 'a topic', eventIDs: ['1'] };

  const omitted = await ctx.callTool('memory.remember', { ...base, text: 'Takes coffee' }, decide);

  const explicit = await ctx.callTool(
    'memory.remember',
    { ...base, text: 'Takes tea', subject: 'owner' },
    decide,
  );

  const items = await ctx.memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(omitted.isError).toBeTrue();
  expect(explicit.isError).toBeTrue();
  expect(items).toStrictEqual([]);
});
