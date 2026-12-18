import { expect, test } from 'bun:test';
import type { AnswerBlock, ModelProvider, ToolSpec } from '@heynixie/agent';
import { listOperations } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { rules } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { threads } from '@heynixie/threads';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { makeToolSurface } from '../make-tool-surface.ts';
import { buildBenchFeature } from '../test-utils/build-bench-feature.ts';
import { buildPostFeature } from '../test-utils/build-post-feature.ts';
import { createPipesFeature } from '../test-utils/create-pipes-feature.ts';
import type { PipesListing } from '../test-utils/create-pipes-feature.ts';

type Answer = readonly AnswerBlock[] | (() => Promise<void>);

async function setupTest() {
  const served: string[] = [];
  const posted: string[] = [];
  const requests: { threadID: string; model: string; tools: readonly ToolSpec[] }[] = [];

  // What each model answers, in order; a model with nothing left says it is done.
  const scripts = new Map<string, Answer[]>();

  const server = { answer: (): Promise<string> => Promise.resolve('wet') };

  const buildProvider = (model: string): ModelProvider => ({
    stream: async function* stream(request) {
      requests.push({ threadID: request.cacheKey, model, tools: request.tools });

      let next = scripts.get(model)?.shift();

      while (typeof next === 'function') {
        await next();

        next = scripts.get(model)?.shift();
      }

      const content = next ?? [{ type: 'text' as const, text: 'done' }];

      yield {
        kind: 'answer' as const,
        message: {
          role: 'assistant' as const,
          content,
          source: { provider: 'test', api: 'test', model },
        },
        stop: content.some((block) => block.type === 'call')
          ? ('calls' as const)
          : ('end' as const),
      };
    },
  });

  const models = new Map([
    ['big', { provider: buildProvider('big'), canLoadTools: true }],
    ['small', { provider: buildProvider('small'), canLoadTools: false }],
  ]);

  const pipes = createPipesFeature((tool, input) => {
    served.push(`${tool} ${JSON.stringify(input)}`);

    return server.answer();
  });

  const post = buildPostFeature(posted);
  const ruling = rules();

  const surface = makeToolSurface({
    gate: null,
    shortIDs: {
      readShortID: () => Promise.resolve(null),
      resolve: () => Promise.resolve(null),
    },
    zone: () => 'UTC',
    collectResultMarks: null,
    loaded: ['bench.start', 'post.write'],
    offers: {
      'pipes.run': (onlyUses) =>
        testHost.host.readPorts((wired) => pipes.readTools(wired, onlyUses)),
      'post.write': post.offerTools,
    },
  });

  const bench = buildBenchFeature({
    surface,
    findModel: (choice) => {
      const model = models.get(choice ?? 'big');

      return model === undefined
        ? null
        : {
            provider: model.provider,
            takes: { contextWindow: 1000, images: null, canLoadTools: model.canLoadTools },
          };
    },
    limits: {
      accounts: (chosen) => ({ type: 'post.account', in: chosen }),
      tools: (chosen) => ({ type: 'pipes.tool', in: chosen }),
    },
    onRequest: () => {},
  });

  const service = threads({
    actorID: 'assistant',
    userID: 'owner',
    operationsFor: () => ['bench.start', 'post.write', 'pipes.run'],
    exchange: { limit: 4, tells: 'home' },
  });

  const features = [ruling.feature, pipes.feature, post.feature, bench.feature] as const;

  const testHost = await startTestHost({
    features,
    services: [service],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    policy: ruling.policy({
      you: 'owner',
      operations: () => listOperations(features, [service]),
      readZone: () => 'UTC',
      isFreshTap: () => false,
      widensAccess: 'ask',
      alwaysAsk: [],
      widenByRule: [],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 3_600_000,
    }),
    outbox: (wired, notice) => service.outbox(wired, notice),
    workers: 'running',
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'bench.start',
    'kernel.answer',
    'kernel.questions',
    'pipes.list',
    'rules.change',
  ]);

  return {
    served,
    posted,
    requests,
    server,
    owner,
    scripts,
    results: bench.readResults,
    readReach: (threadID: string) =>
      testHost.host.readPorts((wired) => bench.readReach(wired, threadID)),
    list: async (listing: PipesListing) => {
      const listed = await owner.act('pipes.list', listing);

      invariant(listed.kind === 'done', 'the listing was not kept');
    },
    addRule: async (body: RuleBody) => {
      const written = await owner.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', 'the rule was not written');
    },
    readQuestion: async () => {
      const read = await owner.act('kernel.questions', { state: 'open' });

      invariant(read.kind === 'done', 'the questions were not read');

      const [question] = read.value;

      invariant(question?.description.kind === 'drawn', 'no question is open');

      return { id: question.id, version: question.description.version };
    },
  };
}

test('it offers each tool of a server as a tool of its own, and runs it through the one operation', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'work', ruling: 'allow', effects: ['bench.*', 'pipes.read'] });

  await ctx.list({
    server: 'garden',
    tools: [
      {
        id: 't1',
        name: 'soil',
        version: '1',
        description: 'Reads how wet a bed is.',
        inputSchema: {
          type: 'object',
          properties: { bed: { type: 'string' } },
          required: ['bed'],
        },
        isReadOnly: true,
      },
    ],
  });

  ctx.scripts.set('small', [
    [{ type: 'call', id: 'c1', name: 'garden_soil', input: { bed: 'north' } }],
  ]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'look', model: 'small' });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(1);
  });

  expect({
    served: ctx.served,
    tools: ctx.requests[0]?.tools.map((tool) => tool.name),
    schema: ctx.requests[0]?.tools.find((tool) => tool.name === 'garden_soil')?.inputSchema,
    isShown: ctx.results('j1')[0]?.includes('wet'),
  }).toStrictEqual({
    served: ['soil {"bed":"north"}'],
    tools: ['bench_start', 'post_write', 'garden_soil'],
    schema: { type: 'object', properties: { bed: { type: 'string' } }, required: ['bed'] },
    isShown: true,
  });
});

test('it names a wrong argument as the server does, and asks nobody', async () => {
  const ctx = await setupTest();

  await ctx.list({
    server: 'garden',
    tools: [
      {
        id: 't1',
        name: 'soil',
        version: '1',
        description: 'Reads how wet a bed is.',
        inputSchema: {
          type: 'object',
          properties: { bed: { type: 'string' } },
          required: ['bed'],
        },
        isReadOnly: true,
      },
    ],
  });

  ctx.scripts.set('small', [[{ type: 'call', id: 'c1', name: 'garden_soil', input: { bed: 4 } }]]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'look', model: 'small' });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(1);
  });

  expect(ctx.results('j1')[0]).toStartWith('The input was refused: input.bed ');
});

test('it calls an approval stale when the tool changed while it waited', async () => {
  const ctx = await setupTest();

  const tool = {
    id: 't1',
    name: 'dig',
    description: 'Digs a bed.',
    inputSchema: { type: 'object' },
    isReadOnly: false,
  };

  await ctx.list({ server: 'garden', tools: [{ ...tool, version: '1' }] });

  ctx.scripts.set('small', [[{ type: 'call', id: 'c1', name: 'garden_dig', input: {} }]]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'dig', model: 'small' });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(1);
  });

  const question = await ctx.readQuestion();

  await ctx.list({ server: 'garden', tools: [{ ...tool, version: '2' }] });

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.version,
  });

  expect(answered).toMatchObject({ kind: 'done', value: { kind: 'stale' } });
  expect(ctx.served).toStrictEqual([]);
});

test('it tells a thread that a tool left between its listing and its use', async () => {
  const ctx = await setupTest();

  await ctx.list({
    server: 'garden',
    tools: [
      {
        id: 't1',
        name: 'soil',
        version: '1',
        description: 'Reads how wet a bed is.',
        inputSchema: { type: 'object' },
        isReadOnly: true,
      },
    ],
  });

  ctx.scripts.set('small', [
    () => ctx.list({ server: 'garden', tools: [] }),
    [{ type: 'call', id: 'c1', name: 'garden_soil', input: {} }],
  ]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'look', model: 'small' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect({
    results: ctx.results('j1'),
    tools: ctx.requests.map((request) => request.tools.map((tool) => tool.name)),
  }).toStrictEqual({
    results: ['You have no tool named garden_soil.'],
    tools: [
      ['bench_start', 'post_write', 'garden_soil'],
      ['bench_start', 'post_write'],
    ],
  });
});

test('it holds a tool that arrived later to a rule on its server', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'read', ruling: 'allow', effects: ['pipes.read'] });

  await ctx.addRule({
    name: 'not the shed',
    ruling: 'deny',
    uses: [{ type: 'pipes.server', in: ['shed'] }],
  });

  await ctx.list({
    server: 'shed',
    tools: [
      {
        id: 't9',
        name: 'count',
        version: '1',
        description: 'Counts the tools.',
        inputSchema: { type: 'object' },
        isReadOnly: true,
      },
    ],
  });

  ctx.scripts.set('small', [[{ type: 'call', id: 'c1', name: 'shed_count', input: {} }]]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'count', model: 'small' });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(1);
  });

  expect(ctx.results('j1')[0]).toStartWith("The owner's rules refuse this call");
  expect(ctx.served).toStrictEqual([]);
});

test('it gives a deferred tool by name until a search loads it', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'read', ruling: 'allow', effects: ['pipes.read'] });

  await ctx.list({
    server: 'garden',
    tools: [
      {
        id: 't1',
        name: 'soil',
        version: '1',
        description: 'Reads how wet a bed is.',
        inputSchema: { type: 'object' },
        isReadOnly: true,
      },
    ],
  });

  ctx.scripts.set('big', [
    [{ type: 'call', id: 'c1', name: 'garden_soil', input: {} }],
    [{ type: 'call', id: 'c2', name: 'tool_search', input: { query: 'wet bed' } }],
    [{ type: 'call', id: 'c3', name: 'garden_soil', input: {} }],
  ]);

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'look' });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(3);
  });

  expect(ctx.results('j1').slice(0, 2)).toStrictEqual([
    'garden_soil is a deferred tool that no search has loaded, so it did not run. Call tool_search to load it, then call it again.',
    '{"tools":["garden_soil"]}',
  ]);

  expect({
    served: ctx.served,
    deferred: ctx.requests.map((request) =>
      request.tools.flatMap((tool) => (tool.isDeferred === true ? [tool.name] : [])),
    ),
  }).toStrictEqual({
    served: ['soil {}'],
    deferred: [['garden_soil'], ['garden_soil'], ['garden_soil'], ['garden_soil']],
  });
});

test('it runs two threads on different models, each with the tools its model can take', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('bench.start', { id: 'j1', brief: 'a', model: 'big' });
  await ctx.owner.act('bench.start', { id: 'j2', brief: 'b', model: 'small' });

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(2);
  });

  expect(ctx.requests.map((request) => [request.threadID, request.model]).toSorted()).toStrictEqual(
    [
      ['j1', 'big'],
      ['j2', 'small'],
    ],
  );
});

test('it refuses a job on a model nixie does not have, before it starts', async () => {
  const ctx = await setupTest();
  const started = await ctx.owner.act('bench.start', { id: 'j1', brief: 'a', model: 'huge' });

  expect(started).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-model' } });
});

test('it leaves the account out of a tool for a job that has only one', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'write', ruling: 'allow', effects: ['post.*'] });

  ctx.scripts.set('small', [
    [{ type: 'call', id: 'c1', name: 'post_write', input: { words: 'Sow now' } }],
  ]);

  await ctx.owner.act('bench.start', {
    id: 'j1',
    brief: 'a',
    model: 'small',
    only: { accounts: ['allotment'] },
  });

  await waitFor(() => {
    expect(ctx.posted).toHaveLength(1);
  });

  const write = ctx.requests[0]?.tools.find((tool) => tool.name === 'post_write');

  expect({
    posted: ctx.posted,
    fields: write?.inputSchema['properties'],
  }).toStrictEqual({
    posted: ['allotment: Sow now'],
    fields: { words: { type: 'string', description: 'What to write.' } },
  });
});

test('it keeps what a job was not given from every job it starts', async () => {
  const ctx = await setupTest();

  await ctx.addRule({ name: 'all', ruling: 'allow', effects: ['bench.*', 'post.*'] });

  ctx.scripts.set('small', [
    [
      {
        type: 'call',
        id: 'c1',
        name: 'bench_start',
        input: { id: 'j2', brief: 'b', model: 'big', only: { accounts: ['home', 'allotment'] } },
      },
    ],
  ]);

  ctx.scripts.set('big', [
    [{ type: 'call', id: 'c2', name: 'post_write', input: { words: 'Hi', account: 'home' } }],
  ]);

  await ctx.owner.act('bench.start', {
    id: 'j1',
    brief: 'a',
    model: 'small',
    operations: ['bench.start', 'post.write'],
    only: { accounts: ['allotment'] },
  });

  await waitFor(() => {
    expect(ctx.posted).toHaveLength(1);
  });

  const reach = await ctx.readReach('j2');

  expect({ posted: ctx.posted, operations: reach?.operations }).toStrictEqual({
    posted: ['allotment: Hi'],
    operations: ['bench.start', 'post.write'],
  });
});

test('it refuses a job wider than its starter', async () => {
  const ctx = await setupTest();

  ctx.scripts.set('small', [
    [
      {
        type: 'call',
        id: 'c1',
        name: 'bench_start',
        input: { id: 'j2', brief: 'b', operations: ['post.write', 'pipes.run'] },
      },
    ],
  ]);

  await ctx.owner.act('bench.start', {
    id: 'j1',
    brief: 'a',
    model: 'small',
    operations: ['bench.start', 'post.write'],
  });

  await ctx.addRule({ name: 'start', ruling: 'allow', effects: ['bench.start'] });

  await waitFor(() => {
    expect(ctx.results('j1')).toHaveLength(1);
  });

  expect({ results: ctx.results('j1'), reach: await ctx.readReach('j2') }).toStrictEqual({
    results: ['{"kind":"wider","names":["pipes.run"]}'],
    reach: null,
  });
});
