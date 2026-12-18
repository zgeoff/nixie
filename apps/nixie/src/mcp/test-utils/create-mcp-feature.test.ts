import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { BED, DIG, ODD, SOIL, WATER, WORK, buildEvent, startMcpHost } from './start-mcp-host.ts';
import type { ToolReply } from './types.ts';

test('it shows a tool by its own name everywhere, and never the row it comes under', async () => {
  const ctx = await startMcpHost();

  await ctx.addRule(WORK);

  // A rule on what a server's tools do: the ones that change nothing.
  await ctx.addRule({
    name: 'read the garden',
    ruling: 'allow',
    effects: ['garden.*'],
    impact: { changesData: false },
  });

  await ctx.list([SOIL, DIG, ODD]);

  ctx.answers.push(
    [{ type: 'call', id: 'c1', name: 'garden_soil', input: {} }],
    [{ type: 'call', id: 'c2', name: 'garden_soil', input: { bed: 'north' } }],
    [{ type: 'call', id: 'c3', name: 'garden_odd', input: {} }],
    [{ type: 'call', id: 'c4', name: 'garden_dig', input: { bed: 'north' } }],
  );

  await ctx.getOwner().act('bench.start', { id: 'j1', brief: 'dig' });

  await waitFor(() => {
    expect(ctx.heard('j1')).toHaveLength(5);
  });

  const asked = await ctx.readQuestions('open');

  await ctx.answer('approve');

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j1')).toHaveLength(6);
  });

  ctx.answers.push([{ type: 'call', id: 'c5', name: 'garden_dig', input: { bed: 'south' } }]);

  await ctx.getOwner().act('bench.start', { id: 'j2', brief: 'dig' });

  await waitFor(() => {
    expect(ctx.heard('j2')).toHaveLength(2);
  });

  await ctx.answer('reject');

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j2')).toHaveLength(3);
  });

  ctx.answers.push([{ type: 'call', id: 'c6', name: 'kernel_activity', input: {} }]);

  await ctx.getOwner().act('bench.start', { id: 'j3', brief: 'look back' });

  await waitFor(() => {
    expect(ctx.heard('j3')).toHaveLength(2);
  });

  const offer = asked[0]?.reason.kind === 'ruling' ? asked[0].reason.reason : null;

  const tested = await ctx.getOwner().act('rules.test', {
    draft: { body: { name: 'no digging', ruling: 'deny', effects: ['garden.dig'] } },
    action: {
      operation: 'garden.dig',
      actorID: 'assistant',
      input: {},
      impact: { changesData: true, undoable: false, widensAccess: false, destinations: [] },
    },
  });

  const shown = {
    tools: ctx.specs,
    heard: ['j1', 'j2', 'j3'].map((id) => ctx.heard(id)),
    asked,
    answered: await ctx.readQuestions('answered'),
    activity: await ctx.readActivity(),
    rules: await ctx.getOwner().act('rules.list', {}),
    tested,
  };

  const plumbing = Object.entries(shown).flatMap(([place, value]) =>
    /what mcp brings|mcp[._]tools/u.test(JSON.stringify(value)) ? [place] : [],
  );

  expect({
    plumbing,
    tools: ctx.specs[0]?.map((tool) => tool.name),
    schema: ctx.specs[0]?.find((tool) => tool.name === 'garden_soil')?.inputSchema,
    served: ctx.calls.map((call) => `${call.tool} ${JSON.stringify(call.input)}`),
    wrong: ctx.heard('j1')[1],
    hidden: ctx.heard('j1')[3],
    card: [asked[0]?.operation, offer?.text],
    always: offer?.detail,
    late: [ctx.heard('j1').at(-1)?.split('\n')[0], ctx.heard('j2').at(-1)],
    tested: tested.kind === 'done' ? [tested.value.draft.kind, tested.value.issues] : tested,
    records: shown.activity.flatMap((record) =>
      record.operation.startsWith('garden.') ? [`${record.operation} ${record.result}`] : [],
    ),
  }).toStrictEqual({
    plumbing: [],
    tools: ['bench_start', 'kernel_activity', 'garden_soil', 'garden_dig'],
    schema: BED,
    served: ['soil {"bed":"north"}', 'dig {"bed":"north"}'],
    wrong: expect.stringContaining('The input was refused: input.bed '),
    hidden: 'You have no tool named garden_odd.',
    card: ['garden.dig', 'no rule allows garden.dig'],
    always: {
      always: {
        name: 'always garden.dig',
        ruling: 'allow',
        effects: ['garden.dig'],
        actors: ['assistant'],
        impact: { destinations: [{ kind: 'server', in: ['garden'] }] },
      },
    },
    late: [
      'Your call to garden.dig settled:',
      'Your call to garden.dig that waited for the owner was rejected by the owner, so it did not run.',
    ],
    tested: ['deny', []],
    records: ['garden.dig rejected', 'garden.dig done', 'garden.soil done'],
  });
});

test('it holds one tool, and every tool of a server, to a rule', async () => {
  const ctx = await startMcpHost();

  await ctx.list([SOIL, DIG]);
  await ctx.list([SOIL], 'shed');
  await ctx.addRule({ name: 'all', ruling: 'allow', effects: ['garden.*', 'shed.*'] });
  await ctx.addRule({ name: 'no digging', ruling: 'deny', effects: ['garden.dig'] });
  await ctx.addRule({ name: 'not the shed', ruling: 'deny', effects: ['shed.*'] });

  const assistant = ctx.host.host.capability({ id: 'assistant', label: '' }, ['what mcp brings']);

  const results = await Promise.all(
    ['garden.soil', 'garden.dig', 'shed.soil'].map((name) =>
      assistant.actUnchecked(name, { bed: 'north' }),
    ),
  );

  expect(results.map((result) => result.kind)).toStrictEqual(['done', 'denied', 'denied']);
});

test('it gives a task only the tools it was given, and passes that to what the task starts', async () => {
  const ctx = await startMcpHost();

  await ctx.addRule({ ...WORK, effects: ['bench.start', 'garden.*'] });
  await ctx.list([SOIL, DIG, WATER]);

  ctx.answers.push(
    [{ type: 'call', id: 'c1', name: 'garden_dig', input: { bed: 'north' } }],
    [{ type: 'call', id: 'c2', name: 'bench_start', input: { id: 'j2', brief: 'more' } }],
  );

  await ctx.getOwner().act('bench.start', {
    id: 'j1',
    brief: 'look',
    only: { tools: ['garden.soil', 'garden.water'] },
  });

  await waitFor(() => {
    expect(ctx.heard('j2').length).toBeGreaterThan(0);
    expect(ctx.specs.length).toBeGreaterThanOrEqual(4);
  });

  expect({
    heard: ctx.heard('j1')[1],
    tools: new Set(ctx.specs.map((list) => list.map((tool) => tool.name).join(' '))),
    calls: ctx.calls,
  }).toStrictEqual({
    heard: 'You have no tool named garden_dig.',
    tools: new Set(['bench_start kernel_activity garden_soil garden_water']),
    calls: [],
  });
});

test('it calls an approval stale when the tool changed, and runs nothing once it went', async () => {
  const ctx = await startMcpHost();

  await ctx.list([DIG]);

  const assistant = ctx.host.host.capability({ id: 'assistant', label: '' }, ['what mcp brings']);

  await assistant.actUnchecked('garden.dig', { bed: 'north' });

  const [before] = await ctx.readQuestions('open');

  const seen = before?.description.kind === 'drawn' ? before.description.version : '';

  await ctx.list([{ ...DIG, description: 'Digs a bed, and the path.' }]);

  const changed = await ctx.answer('approve', undefined, seen);

  await ctx.list([]);
  await ctx.restart();

  const [after] = await ctx.readQuestions('open');
  const gone = await ctx.answer('approve');
  const rejected = await ctx.answer('reject');

  expect({
    changed: changed.kind === 'done' ? changed.value.kind : changed,
    card: after?.description.kind === 'drawn' ? after.description.value.sentence : null,
    operation: after?.operation,
    choices: after?.choices.map((spec) => spec.choice),
    gone: gone.kind === 'done' ? gone.value : gone,
    rejected: rejected.kind === 'done' ? rejected.value.kind : rejected,
    calls: ctx.calls,
  }).toStrictEqual({
    changed: 'stale',
    card: 'Run dig on garden',
    operation: 'garden.dig',
    choices: ['reject'],
    gone: {
      kind: 'invalid-edit',
      issues: [
        {
          path: ['choice'],
          message: 'garden.dig has gone, so the action can only be rejected or dropped',
        },
      ],
    },
    rejected: 'answered',
    calls: [],
  });
});

test('it starts nothing for a tool that has gone, and still says what an earlier call became', async () => {
  const ctx = await startMcpHost();

  await ctx.list([SOIL]);

  const owner = ctx.getOwner();

  const first = await owner.actUnchecked('garden.soil', { bed: 'north' }, { once: 'k1' });

  await ctx.list([]);

  const again = await owner.actUnchecked('garden.soil', { bed: 'north' }, { once: 'k1' });
  const fresh = await owner.actUnchecked('garden.soil', { bed: 'north' });
  const records = await ctx.readActivity();

  invariant('actionID' in first, 'the tool did not run');

  await owner.act('kernel.forget', { subject: { type: 'kernel.action', id: first.actionID } });

  const forgotten = await ctx.readActivity();

  expect({
    first: first.kind,
    again: again.kind === 'done' ? again.value : again,
    fresh,
    records: records.filter((entry) => entry.operation === 'garden.soil').length,
    forgotten: forgotten.some((entry) => entry.operation === 'garden.soil'),
    calls: ctx.calls.length,
  }).toStrictEqual({
    first: 'done',
    again: { text: 'wet' },
    fresh: { kind: 'unreachable', operation: 'garden.soil' },
    records: 1,
    forgotten: true,
    calls: 1,
  });
});

test('it tells the user what a server changed, and takes the change at once', async () => {
  const ctx = await startMcpHost();

  await ctx.addRule({ ...WORK, effects: ['bench.start', 'garden.*'] });
  await ctx.getOwner().act('bench.start', { id: 'home', brief: 'hello' });

  await waitFor(() => {
    expect(ctx.heard('home')).toHaveLength(1);
  });

  await ctx.list([SOIL, DIG]);
  await ctx.list([SOIL, DIG]);
  await ctx.list([{ ...DIG, description: 'Digs a bed, and the path.' }, WATER]);

  ctx.answers.push([{ type: 'call', id: 'c1', name: 'garden_water', input: {} }]);

  await ctx.getOwner().act('bench.start', { id: 'j1', brief: 'water' });

  await waitFor(() => {
    expect(ctx.heard('j1')).toHaveLength(2);
  });

  // It woke nobody, so the thread reads it the next time something else does.
  const before = ctx.heard('home');

  await ctx.getOwner().act('mcp.watch', {
    server: 'forge',
    event: 'issue.created',
    arguments: {},
    threadID: 'home',
  });

  ctx.pages.push({
    events: [{ eventId: 'e1', timestamp: '2031-03-03T00:00:00Z', data: {} }],
    cursor: 'c1',
    truncated: false,
    hasMore: false,
  });

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('home')).toHaveLength(3);
  });

  expect({
    before,
    told: ctx.heard('home')[1],
    calls: ctx.calls.map((call) => call.tool),
  }).toStrictEqual({
    before: ['hello'],
    told: 'garden added water; changed dig; removed soil.',
    calls: ['water'],
  });
});

test('it tells the thread how a call ended when the tool went while the call was out', async () => {
  const ctx = await startMcpHost();

  const reply = Promise.withResolvers<ToolReply>();

  ctx.server.reply = () => reply.promise;

  await ctx.addRule({ ...WORK, effects: ['bench.start', 'garden.*'] });
  await ctx.list([DIG]);

  ctx.answers.push([{ type: 'call', id: 'c1', name: 'garden_dig', input: { bed: 'north' } }]);

  await ctx.getOwner().act('bench.start', { id: 'j1', brief: 'dig' });

  await waitFor(() => {
    expect(ctx.calls).toHaveLength(1);
  });

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j1')).toHaveLength(2);
  });

  await ctx.list([]);

  reply.resolve({ kind: 'complete', text: 'dug' });

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j1')).toHaveLength(3);
  });

  expect(ctx.heard('j1')[2]).toMatch(/^Your call to garden\.dig settled:\n[^]*dug/u);
});

test('it asks whether a cut call happened, by name, once its tool has gone', async () => {
  const ctx = await startMcpHost();

  const reply = Promise.withResolvers<ToolReply>();

  ctx.server.reply = () => reply.promise;

  await ctx.addRule({ name: 'all', ruling: 'allow', effects: ['garden.*'] });
  await ctx.list([DIG]);

  const owner = ctx.getOwner();

  const sent = await owner.actUnchecked('garden.dig', { bed: 'north' }, { waitForOutcomeMs: 0 });

  invariant('actionID' in sent, 'the tool did not run');

  await waitFor(() => {
    expect(ctx.calls).toHaveLength(1);
  });

  await ctx.list([]);

  reply.reject(new Error('the line was cut'));

  await waitFor(async () => {
    const open = await ctx.readQuestions('open');

    expect(open).toHaveLength(1);
  });

  await ctx.restart();

  const [question] = await ctx.readQuestions('open');
  const answered = await ctx.answer('happened');

  expect({
    operation: question?.operation,
    reason: question?.reason.kind,
    card: question?.description.kind === 'drawn' ? question.description.value.sentence : null,
    choices: question?.choices.map((spec) => spec.choice),
    answered: answered.kind === 'done' ? answered.value.kind : answered,
  }).toStrictEqual({
    operation: 'garden.dig',
    reason: 'unknown-send',
    card: 'Run dig on garden',
    choices: ['happened', 'drop'],
    answered: 'answered',
  });
});

test('it drops an approval given in a pause when the server is gone as nixie goes on', async () => {
  const ctx = await startMcpHost();

  await ctx.list([DIG]);

  const assistant = ctx.host.host.capability({ id: 'assistant', label: '' }, ['what mcp brings']);

  await assistant.actUnchecked('garden.dig', { bed: 'north' });

  const owner = ctx.getOwner();

  await owner.act('kernel.pause', {});

  const approved = await ctx.answer('approve');

  await owner.act('mcp.disconnect', { server: 'garden' });
  await owner.act('kernel.resume', {});

  await waitFor(async () => {
    const [question] = await ctx.readQuestions('open');

    expect([question?.operation, question?.choices.map((spec) => spec.choice)]).toStrictEqual([
      'garden.dig',
      ['reject'],
    ]);
  });

  const rejected = await ctx.answer('reject');

  expect({
    approved: approved.kind === 'done' ? approved.value.kind : approved,
    rejected: rejected.kind === 'done' ? rejected.value.kind : rejected,
    calls: ctx.calls,
  }).toStrictEqual({ approved: 'kept', rejected: 'answered', calls: [] });
});

test('it sends nothing for a call that still waited when its server was disconnected', async () => {
  const ctx = await startMcpHost();

  await ctx.list([DIG]);

  const owner = ctx.getOwner();

  await owner.act('kernel.pause', {});
  await owner.actUnchecked('garden.dig', { bed: 'north' }, { waitForOutcomeMs: 0 });
  await owner.act('mcp.disconnect', { server: 'garden' });
  await owner.act('kernel.resume', {});

  await waitFor(async () => {
    const records = await ctx.readActivity();

    const record = records.find((entry) => entry.operation === 'garden.dig');

    expect(record?.sends.map((send) => send.outcome)).toStrictEqual(['failed']);
  });

  expect(ctx.calls).toStrictEqual([]);
});

test('it takes everything of a server away at once when the user disconnects it', async () => {
  const ctx = await startMcpHost();

  await ctx.list([SOIL]);
  await ctx.list([SOIL], 'shed');

  const owner = ctx.getOwner();

  const names = () =>
    owner
      .list()
      .flatMap((listing) => (listing.toolName.endsWith('soil') ? [listing.operation] : []));

  const before = names();

  await owner.act('mcp.disconnect', { server: 'garden' });

  const after = names();

  const acted = await owner.actUnchecked('garden.soil', { bed: 'north' });

  await ctx.restart();

  const restarted = await ctx.getOwner().actUnchecked('garden.soil', { bed: 'north' });

  expect({ before, after, acted: acted.kind, restarted: restarted.kind }).toStrictEqual({
    before: ['garden.soil', 'shed.soil'],
    after: ['shed.soil'],
    acted: 'unreachable',
    restarted: 'unreachable',
  });
});

test('it narrows a task to one server by the name of the server', async () => {
  const ctx = await startMcpHost();

  await ctx.addRule(WORK);
  await ctx.list([SOIL, DIG]);
  await ctx.list([SOIL], 'shed');
  await ctx.getOwner().act('bench.start', { id: 'j1', brief: 'look', only: { tools: ['shed'] } });

  await waitFor(() => {
    expect(ctx.specs).toHaveLength(1);
  });

  expect(ctx.specs[0]?.map((tool) => tool.name)).toStrictEqual([
    'bench_start',
    'kernel_activity',
    'shed_soil',
  ]);
});

test('it asks the user what a server needs midway, and goes on with the answer after a restart', async () => {
  const ctx = await startMcpHost();

  ctx.server.reply = (request) => {
    const reply: ToolReply =
      request.answered === null
        ? {
            kind: 'input-required',
            message: 'How deep?',
            requestedSchema: { properties: { depth: { type: 'string', enum: ['10', '20'] } } },
            requestState: 'half-dug',
          }
        : { kind: 'complete', text: 'dug' };

    return Promise.resolve(reply);
  };

  await ctx.addRule({ ...WORK, effects: ['bench.start', 'garden.*'] });
  await ctx.list([DIG]);

  const owner = ctx.getOwner();

  const sent = await owner.actUnchecked('garden.dig', { bed: 'north' }, { waitForOutcomeMs: 0 });

  invariant('actionID' in sent, 'the tool did not run');

  await waitFor(async () => {
    const open = await ctx.readQuestions('open');

    expect(open).toHaveLength(1);
  });

  await ctx.restart();

  const [question] = await ctx.readQuestions('open');
  const wrong = await ctx.answer('approve', [{ path: ['width'], value: '10' }]);
  const answered = await ctx.answer('approve', [{ path: ['depth'], value: '20' }]);

  await waitFor(async () => {
    const records = await ctx.readActivity();

    const record = records.find((entry) => entry.id === sent.actionID);

    expect(record?.result).toBe('done');
  });

  expect({
    operation: question?.operation,
    reason: question?.reason.kind === 'ruling' ? question.reason.reason.text : null,
    description: question?.description.kind === 'drawn' ? question.description.value : null,
    wrong: wrong.kind === 'done' ? wrong.value.kind : wrong,
    answered: answered.kind === 'done' ? answered.value.kind : answered,
    calls: ctx.calls.map((call) => call.answered),
  }).toStrictEqual({
    operation: 'garden.dig',
    reason: 'garden asks: How deep?',
    description: {
      sentence: 'Run dig on garden',
      fields: [
        {
          label: 'depth',
          value: '',
          edit: {
            path: ['depth'],
            kind: 'schema',
            schema: { type: 'string', enum: ['10', '20'] },
          },
        },
      ],
      approveLabel: 'Answer',
    },
    wrong: 'invalid-edit',
    answered: 'answered',
    calls: [null, { requestState: 'half-dug', inputResponses: { depth: '20' } }],
  });
});

test('it wakes a thread for an event, goes on from its place after a restart, and says what was skipped', async () => {
  const ctx = await startMcpHost();

  await ctx.addRule(WORK);
  await ctx.getOwner().act('bench.start', { id: 'j1', brief: 'watch' });

  await ctx.getOwner().act('mcp.watch', {
    server: 'forge',
    event: 'issue.created',
    arguments: { repo: 'kite' },
    threadID: 'j1',
  });

  ctx.pages.push(
    { events: [buildEvent('e1', 'It leaks')], cursor: 'c1', truncated: false, hasMore: true },
    { events: [buildEvent('e1', 'It leaks')], cursor: 'c2', truncated: false, hasMore: false },
  );

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j1')).toHaveLength(2);
  });

  const before = ctx.heard('j1');

  await ctx.restart();

  ctx.polls.length = 0;

  ctx.pages.push({
    events: [buildEvent('e9', 'It burns')],
    cursor: 'c9',
    truncated: true,
    hasMore: false,
  });

  await waitFor(() => {
    ctx.clock.advance(10_000);

    expect(ctx.heard('j1')).toHaveLength(2);
  });

  expect({ before, place: ctx.polls[0]?.cursor, after: ctx.heard('j1') }).toStrictEqual({
    before: [
      'watch',
      expect.stringMatching(
        /^forge says issue\.created: <tool-result source="untrusted"[^]*It leaks/u,
      ),
    ],
    place: 'c2',
    after: [
      'forge skipped some issue.created events, so look at how things stand now.',
      expect.stringMatching(
        /^forge says issue\.created: <tool-result source="untrusted"[^]*It burns/u,
      ),
    ],
  });
});
