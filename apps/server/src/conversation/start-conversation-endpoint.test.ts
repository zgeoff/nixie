import { expect, onTestFinished, spyOn, test } from 'bun:test';
import {
  createMockGitHubRepo,
  githubAPIURL,
  writeMockBranchFile,
} from '@heynixie/definitions-repo-github/mocks';
import { network } from '@heynixie/mock-server';
import { buildPromptVersion } from '@heynixie/prompts/test-utils';
import { kagiAPIURL, kagiStore } from '@heynixie/search-kagi/mocks';
import { waitForCondition } from '@heynixie/testing';
import { toSDKToolName } from '@heynixie/tools/names';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { readHostLedger } from '../test-utils/read-host-ledger';
import { runHostCommand } from '../test-utils/run-host-command';
import { seedPaidBudgetSpend } from '../test-utils/seed-paid-budget-spend';
import { sendClientMessage } from '../test-utils/send-client-message';
import type { InProcessNixieOptions } from '../test-utils/start-in-process-nixie';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  const clock = createFakeClock({ startMs: Date.now() });

  return {
    clock,
    startNixie: startInProcessNixie,

    // a nixie whose writer, and each wait that reads it, runs on the clock that only the test moves
    startNixieOnClock: (options: Pick<InProcessNixieOptions, 'extraConfig' | 'extraSecrets'>) =>
      startInProcessNixie({ ...options, clock }),
  };
}

test('it serves prompt.read to the conversation, which returns the built-in compaction prompt', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies(
    { toolUse: { name: 'prompt.read', input: { id: 'compaction' } } },
    { text: 'Read it.' },
  );

  await sendClientMessage(api.client, { text: 'Show me the compaction prompt.' }, 'Read it.');

  const read = ctx.toolResults.at(-1);

  invariant(read);

  const answer: unknown = JSON.parse(read.result);

  expect(read.name).toBe('prompt.read');

  expect(answer).toMatchObject({
    structuredContent: {
      id: 'compaction',
      parts: [
        { name: 'instruction', override: null },
        { name: 'safety', override: null },
      ],
      template: { text: '{{ parts.instruction }}\n{{ parts.safety }}', override: null },
    },
  });
});

test("it refuses the conversation's silent end on a turn that holds your message, and records the reply it then writes", async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies(
    { toolUse: { name: 'turn.end_silently', input: {} } },
    { text: 'Yes, the ferry runs on Sunday.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'Does the ferry run on Sunday?' },
    'Yes, the ferry runs on Sunday.',
  );

  const refused = ctx.toolResults.at(-1);
  const ended = records.find((record) => record.kind === 'model.turn_ended');
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'turn.end_silently',
    result: {
      content: [{ type: 'text', text: 'this turn has a message from your human, so reply' }],
      isError: true,
    },
  });

  expect(ended).toStrictEqual({
    context: { size: expect.any(Number), window: 10_000_000 },
    kind: 'model.turn_ended',
    recordedAt: expect.any(Date),
    sequence: expect.any(Number),
    thread: 'conversation',
  });
});

test.each([
  ['a config with no owner name', undefined, 'no reply to your human and no task message'],
  ['a config with an owner name', 'Rowan', 'no reply to Rowan and no task message'],
])('it describes the silent end with the owner name of %s', async (_title, name, expected) => {
  const nixie = await startInProcessNixie({
    extraConfig: name === undefined ? [] : ['owner:', `  name: ${name}`],
  });

  const api = await createTestClient(nixie);

  const held = Promise.withResolvers<undefined>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => held.promise });

  const sent = sendClientMessage(api.client, { text: 'Hi.' }, 'Hello.');

  // The turn's token lists its tools only while the turn runs, so the reply holds it open.
  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.frame.type === 'turn'),
  );

  const turn = nixie.guest.received.findLast(
    (received) => received.owner === 'conversation' && received.frame.type === 'turn',
  );

  invariant(turn);

  const tools = await nixie.readTools(turn);

  held.resolve(undefined);

  await sent;

  expect(tools).toContainEqual(
    expect.objectContaining({
      name: 'turn.end_silently',
      description: expect.toInclude(expected),
    }),
  );
});

test('it refuses a prompt.edit proposal whose template reads a path the prompt does not accept, and keeps no proposal', async () => {
  await createMockGitHubRepo({ repository: 'harbour/definitions', base: 'main', token: 'token-a' });

  await writeMockBranchFile({
    repository: 'harbour/definitions',
    branch: 'main',
    path: 'nixie.yaml',
    text: 'format: 3\n',
  });

  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export:',
      '  repository: harbour/definitions',
      `  api_url: ${githubAPIURL}`,
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    {
      toolUse: {
        name: 'prompt.edit',
        input: {
          id: 'compaction',
          version: buildPromptVersion('compaction', undefined),
          part: '_template',
          body: '{{ parts.instruction }}\n{{ owner.birthday }}',
          reason: 'Greet the owner on the day.',
        },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Mention my birthday.' }, 'Refused.');

  const written = nixie.toolResults.at(-1);

  invariant(written);

  const answer: unknown = JSON.parse(written.result);

  const pending = await runHostCommand(nixie.configPath, ['prompt-pending']);

  expect(written.name).toBe('prompt.edit');

  expect(answer).toMatchObject({
    isError: true,
    content: [
      {
        type: 'text',
        text: 'the override fails the definitions checks: nixie.yaml: the template of the compaction prompt reads {{ owner.birthday }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words, parts.instruction, parts.safety',
      },
    ],
  });

  expect(pending.stdout.trim()).toBe('[]');
});

test('it starts a task from the conversation, and lists it under the name the conversation gave', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'I passed this to the Garden plan task, where it is queued.' },
  );

  await sendClientMessage(
    api.client,
    { text: 'Plan the vegetable beds for spring.' },
    'I passed this to the Garden plan task, where it is queued.',
  );

  const started = ctx.toolResults.at(-1);

  invariant(started);

  const answer = z
    .object({ structuredContent: z.object({ taskID: z.string(), name: z.string() }) })
    .parse(JSON.parse(started.result));

  const listed = await api.client.tasks.list({});

  expect(listed.tasks.find((task) => task.taskID === answer.structuredContent.taskID)?.name).toBe(
    'Garden plan',
  );
});

test('it refuses a task start from the conversation that gives the task task.list_definitions', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Chore check',
          brief: 'List the chores that run each week.',
          tools: ['task.list_definitions'],
        },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Check the weekly chores.' }, 'Refused.');

  const refused = ctx.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'task.start',
    result: {
      content: [
        {
          type: 'text',
          text: expect.stringMatching(
            /^only the conversation can use task\.list_definitions, so nixie started nothing\./u,
          ),
        },
      ],
      isError: true,
    },
  });

  expect(refused?.result).not.toInclude(
    'task.list_definitions or mcp__nixie__task_list_definitions',
  );
});

test('it rejects impossible dates in one-off and repeating reminder calls', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  const reminder = { name: 'Walk', note: 'Visit the park' };
  const repeat = { frequency: 'daily', at: ['08:00'], starts: '2027-02-29' };

  ctx.guest.addReplies(
    {
      toolUses: [
        { name: 'reminder.set', input: { ...reminder, trigger: { at: '2027-02-29T08:00:00' } } },
        { name: 'reminder.set', input: { ...reminder, trigger: { schedule: { repeat } } } },
      ],
    },
    { text: 'Invalid dates.' },
  );

  await sendClientMessage(api.client, { text: 'Check the park reminder dates.' }, 'Invalid dates.');

  const results = ctx.toolResults.filter((call) => call.name === 'reminder.set');

  expect(results).toHaveLength(2);

  for (const call of results) {
    const reply: unknown = JSON.parse(call.result);

    expect(reply).toMatchObject({
      isError: true,
      content: [{ type: 'text', text: expect.stringContaining('trigger') }],
    });
  }
});

test("it lists the conversation's reminders to a started task that holds reminder.list", async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'reminder.set',
        input: {
          name: 'Water the ferns',
          note: 'Give the ferns a cup of water.',
          trigger: { at: '2099-01-01T09:00:00' },
        },
      },
    },
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Reminder check',
          brief: 'Read the reminders that wait.',
          tools: ['reminder.list'],
        },
      },
    },
    { text: 'Started.' },
  );

  ctx.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'reminder.list', input: {} } },
    { text: 'Listed.' },
  );

  await sendClientMessage(api.client, { text: 'Remind me to water the ferns.' }, 'Started.');
  await waitForCondition(() => ctx.toolResults.some((result) => result.name === 'reminder.list'));

  const listed = ctx.toolResults.find((result) => result.name === 'reminder.list');

  expect(listed?.result).toInclude('Water the ferns');
  expect(listed?.result).not.toInclude('"isError":true');
});

test.each([
  'reminder.set',
  'reminder.update',
  'reminder.cancel',
  'reminder.snooze',
  'reminder.skip',
])('it refuses a task start from the conversation that gives the task %s', async (name) => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Fern care', brief: 'Look after the ferns.', tools: [name] },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Look after the ferns.' }, 'Refused.');

  const refused = ctx.toolResults.at(-1);

  expect(refused?.result).toInclude(
    `only the conversation can use ${name}, so nixie started nothing.`,
  );
});

test('it holds a started task waiting with its message unread, and never fails it', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'Started.' },
  );

  await sendClientMessage(api.client, { text: 'Plan the vegetable beds for spring.' }, 'Started.');

  const listed = await api.client.tasks.list({});

  const garden = listed.tasks.find((task) => task.name === 'Garden plan');

  invariant(garden);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.message',
        input: { to: garden.taskID, kind: 'report', body: 'Use the north bed for beans.' },
      },
    },
    { text: 'Passed on.' },
  );

  await sendClientMessage(api.client, { text: 'Beans go in the north bed.' }, 'Passed on.');

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: garden.taskID });

    return page.records.filter((record) => record.kind === 'task.step_committed').length >= 2;
  });

  const page = await api.client.conversation.read({ thread: garden.taskID });
  const after = await api.client.tasks.list({});

  expect(page.records.map((record) => record.kind)).not.toContain('task.step_errored');
  expect(after.tasks.find((task) => task.taskID === garden.taskID)?.state).toBe('waiting');
});

test('it closes a started task from the conversation with task.close, and shows the model no sandbox', async () => {
  const base = setupTest();

  const ctx = await base.startNixie({ features: ['code', 'computer'] });
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'Started.' },
  );

  await sendClientMessage(api.client, { text: 'Plan the vegetable beds for spring.' }, 'Started.');

  const listed = await api.client.tasks.list({});

  const garden = listed.tasks.find((task) => task.name === 'Garden plan');

  invariant(garden);

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: garden.taskID });

    return page.records.some((record) => record.kind === 'task.step_committed');
  });

  const tools: { readonly name: string }[] = [];

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: { name: 'task.close', input: { taskID: garden.taskID } },
      onTools: (declarations) => {
        tools.push(...declarations);
      },
    },
    { text: 'Closed it.' },
  );

  await sendClientMessage(api.client, { text: 'You can drop the garden plan.' }, 'Closed it.');

  const closeResult = ctx.toolResults.at(-1);

  invariant(closeResult);

  const answer = z
    .object({
      structuredContent: z.object({
        taskID: z.string(),
        name: z.string(),
        state: z.string(),
        wasClosed: z.boolean(),
      }),
    })
    .parse(JSON.parse(closeResult.result));

  const after = await api.client.tasks.read({ taskID: garden.taskID });
  const taskThread = await api.client.conversation.read({ thread: garden.taskID });
  const conversationThread = await api.client.conversation.read({ thread: 'conversation' });

  expect(answer.structuredContent).toStrictEqual({
    taskID: garden.taskID,
    name: 'Garden plan',
    state: 'closed',
    wasClosed: false,
  });

  expect(after).toMatchObject({ state: 'closed', closedBy: 'nixie' });

  expect(
    [
      closeResult.result,
      JSON.stringify(taskThread.records),
      JSON.stringify(conversationThread.records),
    ].join('\n'),
  ).not.toMatch(/sandbox/iu);

  const turns = ctx.guest.received.filter((received) => received.frame.type === 'turn');

  const shown = JSON.stringify({
    tools,
    turns: turns.map((received) =>
      received.frame.type === 'turn'
        ? { systemPrompt: received.frame.systemPrompt, input: received.frame.input }
        : null,
    ),
    results: ctx.toolResults,
  });

  const sandboxIDs = [
    ...new Set([
      ...ctx.guest.received.map((received) => received.sandboxID),
      ...ctx.guest.readSandboxIDs(),
    ]),
  ];

  expect(tools.map((tool) => tool.name)).toContain(toSDKToolName('task.close'));
  expect(sandboxIDs.length).toBeGreaterThan(1);
  expect(sandboxIDs.filter((sandboxID) => shown.includes(sandboxID))).toStrictEqual([]);
});

test('it puts no task board in the turn after a task starts, and keeps the system prompt the same bytes between turns', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Seed order', brief: 'Order the bean and pea seed for spring.' },
      },
    },
    { text: 'Started.' },
    { text: 'The seed order is under way.' },
  );

  await sendClientMessage(api.client, { text: 'Order the spring seed.' }, 'Started.');

  await sendClientMessage(
    api.client,
    { text: 'How is the seed coming along?' },
    'The seed order is under way.',
  );

  const [first, second] = ctx.guest.received.flatMap((received) =>
    received.owner === 'conversation' && received.frame.type === 'turn' ? [received.frame] : [],
  );

  invariant(first);
  invariant(second);

  expect(second.systemPrompt).toBe(first.systemPrompt);
  expect(second.systemPrompt).not.toInclude('Seed order');
  expect(JSON.stringify(second.input)).not.toInclude('Seed order');
});

test("it serves search to the conversation with the key from the secrets file, shows the model no cost, and keeps the search's cost on the call's record", async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'low tide today',
    url: 'https://tides.test/bondi',
    title: 'Bondi tide times',
    snippet: 'Low tide at 13:40.',
    time: '2026-11-06T21:00:00Z',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'low tide today' } } },
    { text: 'Low tide is at 13:40.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'When is low tide at Bondi?' },
    'Low tide is at 13:40.',
  );

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  const answer: unknown = JSON.parse(searched.result);

  const hits = [
    {
      link: 'L1',
      title: 'Bondi tide times',
      url: 'https://tides.test/bondi',
      snippet: 'Low tide at 13:40.',
      date: '2026-11-06',
    },
  ];

  expect(answer).toStrictEqual({
    content: [
      {
        type: 'text',
        text: expect.stringMatching(
          /^<tool-result source="untrusted" fence="[0-9a-f]+">\n.*\n<\/tool-result fence="[0-9a-f]+">$/u,
        ),
      },
    ],
  });

  expect(records.find((record) => record.kind === 'tool_result')?.toolCall).toStrictEqual({
    callID: expect.any(String),
    runID: 'conversation',
    outcome: 'result',
    content: { result: { hits }, hidden: { costUSD: 0.012 } },
  });
});

test('it charges and records the one search price that the config sets, and the ledger row holds it', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      '  price_micros: 15000',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'low tide today',
    url: 'https://tides.test/bondi',
    title: 'Bondi tide times',
    snippet: 'Low tide at 13:40.',
    time: '2026-11-06T21:00:00Z',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'low tide today' } } },
    { text: 'Low tide is at 13:40.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'When is low tide at Bondi?' },
    'Low tide is at 13:40.',
  );

  const result = records.find((record) => record.kind === 'tool_result');

  const day = await readHostLedger(nixie.configPath, 'web.search-day');

  expect(result?.toolCall).toMatchObject({ content: { hidden: { costUSD: 0.015 } } });
  expect(day.spentMicros).toBe(15_000);
});

test('it serves the image tools to the conversation when the config sets an images block', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'images:',
      '  default: main',
      '  profiles:',
      '    main:',
      '      provider: openai',
      '      model: model-a',
      '      credential: deployment:images',
      '      prices: { 1024x1024: 40000, 1536x1024: 60000, 1024x1536: 60000 }',
    ],
    extraSecrets: ['connector_credentials:', '  images: images-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'image.list', input: {} } },
    { text: 'No pictures yet.' },
  );

  await sendClientMessage(api.client, { text: 'What pictures do we have?' }, 'No pictures yet.');

  const listed = nixie.toolResults.at(-1);

  invariant(listed);

  expect(JSON.parse(listed.result)).toMatchObject({
    structuredContent: { images: [], next: null },
  });
});

test('it keeps the search key out of every record, log event and sandbox', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: invented-search-key'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'invented-search-key' });

  await kagiStore.results.create({
    query: 'ferry timetable',
    url: 'https://ferries.test/manly',
    title: 'Manly ferry',
    snippet: 'Every 30 minutes.',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Every 30 minutes.' },
  );

  await sendClientMessage(api.client, { text: 'When is the next ferry?' }, 'Every 30 minutes.');

  nixie.signalStop();

  const exited = await nixie.waitForExit();
  const files = await nixie.readDataFiles();

  expect({
    records: JSON.stringify(exited.records).includes('invented-search-key'),
    toolResults: JSON.stringify(nixie.toolResults).includes('invented-search-key'),
    files: files
      .filter((file) => file.text.includes('invented-search-key'))
      .map((file) => file.name),
    logEvents: JSON.stringify(nixie.readLogEvents()).includes('invented-search-key'),
    sandboxFiles: nixie.guest.collectFilesWithText('invented-search-key'),
    sandboxFrames: JSON.stringify(nixie.guest.received).includes('invented-search-key'),
  }).toStrictEqual({
    records: false,
    toolResults: false,
    files: [],
    logEvents: false,
    sandboxFiles: [],
    sandboxFrames: false,
  });
});

test('it refuses the second search of a day under the cap of 1 the configuration sets', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  daily_call_cap: 1',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { toolUse: { name: 'web.search', input: { query: 'bus timetable' } } },
    { text: 'Searched twice.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched twice.');

  const refused = nixie.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'web.search',
    result: {
      content: [
        {
          type: 'text',
          text: expect.stringMatching(
            /^the search cap of 1 calls a day is reached, and it resets at midnight Australia\/Sydney time, when \d{4}-\d{2}-\d{2} starts$/u,
          ),
        },
      ],
      isError: true,
    },
  });
});

test('it charges a search to its day and month budgets before Kagi sees it', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  const seen: unknown[] = [];

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  kagiStore.hooks.onRequest = async () => {
    const day = await readHostLedger(nixie.configPath, 'web.search-day');
    const month = await readHostLedger(nixie.configPath, 'web.search-month');

    seen.push({ day: day.spentMicros, month: month.spentMicros });
  };

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Searched.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched.');

  const day = await readHostLedger(nixie.configPath, 'web.search-day');
  const month = await readHostLedger(nixie.configPath, 'web.search-month');

  expect(seen).toStrictEqual([{ day: 12_000, month: 12_000 }]);
  expect(day.spentMicros).toBe(12_000);
  expect(month.spentMicros).toBe(12_000);
});

test('it credits both charges of a search that Kagi fails', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  const day = await readHostLedger(nixie.configPath, 'web.search-day');
  const month = await readHostLedger(nixie.configPath, 'web.search-month');

  expect(kagiStore.requests.findMany()).toHaveLength(1);
  expect(day.spentMicros).toBe(0);
  expect(month.spentMicros).toBe(0);
  expect(day.charges).toHaveLength(1);
  expect(month.charges).toHaveLength(1);
});

test('it refuses a search whose day budget is full, with the budget notice, and Kagi sees nothing', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
    beforeStart: (files) =>
      seedPaidBudgetSpend(files, {
        tool: 'web.search',
        budgetID: 'web.search-day',
        amountMicros: 5_000_000,
      }),
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Refused.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'How do I get to Manly?' },
    'Refused.',
  );

  const refused = nixie.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  const noticeMessage = records.findLast((record) => record.toolCall?.outcome !== undefined)
    ?.toolCall?.content?.['message'];

  expect(result).toMatchObject({
    content: [
      {
        type: 'text',
        text: 'budget reached: web.search-day. Resets at midnight.',
      },
    ],
    isError: true,
  });

  expect(noticeMessage).toBe('budget reached: web.search-day. Resets at midnight.');
  expect(kagiStore.requests.findMany()).toHaveLength(0);
});

test('it counts a search that Kagi fails against the daily cap, and refuses the next without a charge', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  daily_call_cap: 1',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { toolUse: { name: 'web.search', input: { query: 'bus timetable' } } },
    { text: 'Searched twice.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched twice.');

  const refused = nixie.toolResults.at(-1);

  const day = await readHostLedger(nixie.configPath, 'web.search-day');

  expect(refused?.result).toInclude('the search cap of 1 calls a day is reached');
  expect(kagiStore.requests.findMany()).toHaveLength(1);
  expect(day.charges).toHaveLength(1);
  expect(day.spentMicros).toBe(0);
});

test('it offers no reminder tools or directions to use them with reminders off', async () => {
  const ctx = await startInProcessNixie({ extraConfig: ['reminders: null'] });
  const api = await createTestClient(ctx);

  const gate = Promise.withResolvers<void>();

  ctx.guest.addReplies({ text: 'Ready.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hello.',
    thread: 'conversation',
  });

  await waitForCondition(() => ctx.guest.turns.length === 1);

  const [received] = ctx.guest.received;

  invariant(received);

  const tools = await ctx.readTools(received);

  gate.resolve();

  const text = JSON.stringify(tools);

  expect(text).toContain('"name":"task.define"');
  expect(text).not.toContain('reminder.');

  invariant(received.frame.type === 'turn');

  expect(received.frame.systemPrompt).not.toContain('Set a reminder for anything owed');
});

test('it offers no search tool when the configuration names no search credential', async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).not.toContain('web.search');
});

test('it lets no registered tool run a call that no rule in force allows', async () => {
  const ctx = await startInProcessNixie({
    features: ['code', 'computer', 'devices', 'google', 'mcp'],
    hasStarterRules: false,
  });

  const api = await createTestClient(ctx);

  const gate = Promise.withResolvers<void>();

  await ctx.waitForLogEvent('ready');

  ctx.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => ctx.guest.turns.length === 1);

  const [received] = ctx.guest.received;

  invariant(received);

  const names = await ctx.readToolNames(received);
  const answers = await Promise.all(names.map((name) => ctx.callTool(received, name, {})));

  gate.resolve();

  // A tool whose prepare hook refuses before the decision, such as a screenshot that cannot read the
  // window in front, never runs.
  const ran = answers.flatMap((answer, index) =>
    answer.includes('"isError":true') ||
    answer.includes('Waiting for approval') ||
    answer.includes('"structuredContent":{"refused":')
      ? []
      : [`${names[index] ?? '?'}: ${answer}`],
  );

  expect(
    answers.filter((answer) => answer.includes('Waiting for approval')).length,
  ).toBeGreaterThan(3);

  expect(ran).toStrictEqual([]);
});

test('it offers the conversation both task.start and coding.start when the configuration sets a coding runner', async () => {
  // the runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
  network.use(
    http.post('https://atc.example.test/rpc/*', () =>
      HttpResponse.json({ error: 'refused' }, { status: 500 }),
    ),
  );

  const nixie = await startInProcessNixie({
    extraConfig: [
      'coding:',
      '  atc:',
      '    url: https://atc.example.test',
      '    principal: service:nixie',
      '    token: deployment:atc_token',
      '    targets:',
      '      - { daemon: cloud, target: cloud }',
      '    defaultTarget: cloud/cloud',
    ],
    extraSecrets: ['connector_credentials:', '  atc_token: atcs_token-value'],
  });

  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  // The test network drops its handlers when a test ends, before the hook that stops nixie runs,
  // and the coding runner keeps requesting the gateway until nixie stops.
  nixie.signalStop();

  await nixie.exited;

  expect(names).toIncludeAllMembers(['task.start', 'coding.start']);
});

test('it offers the conversation no coding.start when the configuration sets no coding runner', async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).toContain('task.start');
  expect(names).not.toContain('coding.start');
});

test('it makes the one attempt that the deployment allows at a search that Kagi fails', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 1',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  kagiStore.hooks.failWith = 503;

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  expect(kagiStore.requests.findMany()).toHaveLength(1);

  expect(JSON.parse(searched.result)).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('"kind":"failed"') }],
  });
});

test('it tries a search again after a server error, up to the attempts that the deployment allows', async () => {
  const ctx = setupTest();

  // the least jitter, so the first backoff of 1 s spread by a quarter is 750 ms
  const random = spyOn(Math, 'random').mockReturnValue(0);

  onTestFinished(() => {
    random.mockRestore();
  });

  const nixie = await ctx.startNixieOnClock({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 2',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  const sentAtMs = ctx.clock.now();
  const requestsAtMs: number[] = [];

  kagiStore.hooks.failWith = 503;

  kagiStore.hooks.onRequest = () => {
    requestsAtMs.push(ctx.clock.now() - sentAtMs);

    return Promise.resolve();
  };

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  const sending = sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  await waitFor(() => {
    expect(ctx.clock.readNextDueMs()).toBe(sentAtMs + 750);
  });

  ctx.clock.advance(750);

  await waitFor(() => {
    expect(nixie.toolResults).toHaveLength(1);
  });

  await sending;

  const [searched] = nixie.toolResults;

  invariant(searched);

  const result: unknown = JSON.parse(searched.result);

  expect({ requestsAtMs, result }).toStrictEqual({
    requestsAtMs: [0, 750],
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            origin: 'provider',
            kind: 'failed',
            status: 503,
            detail: 'Backend busy',
          }),
        },
      ],
      isError: true,
    },
  });
});

test('it returns the search of a retry that follows a server error as a success', async () => {
  const ctx = setupTest();

  // the least jitter, so the first backoff of 1 s spread by a quarter is 750 ms
  const random = spyOn(Math, 'random').mockReturnValue(0);

  onTestFinished(() => {
    random.mockRestore();
  });

  const nixie = await ctx.startNixieOnClock({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  const sentAtMs = ctx.clock.now();
  const requestsAtMs: number[] = [];

  kagiStore.hooks.onRequest = () => {
    requestsAtMs.push(ctx.clock.now() - sentAtMs);

    return Promise.resolve();
  };

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'ferry timetable',
    url: 'https://ferries.test/manly',
    title: 'Manly ferry times',
    snippet: 'Every 30 minutes.',
    time: null,
  });

  kagiStore.hooks.failFirst = [{ status: 503 }];

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Every 30 minutes.' },
  );

  const sending = sendClientMessage(
    api.client,
    { text: 'How do I get to Manly?' },
    'Every 30 minutes.',
  );

  await waitFor(() => {
    expect(ctx.clock.readNextDueMs()).toBe(sentAtMs + 750);
  });

  ctx.clock.advance(750);

  const records = await sending;

  expect({
    requestsAtMs,
    toolCall: records.find((record) => record.kind === 'tool_result')?.toolCall,
  }).toStrictEqual({
    requestsAtMs: [0, 750],
    toolCall: {
      callID: expect.any(String),
      runID: 'conversation',
      outcome: 'result',
      content: {
        hidden: { costUSD: 0.012 },
        result: {
          hits: [
            {
              link: 'L1',
              title: 'Manly ferry times',
              url: 'https://ferries.test/manly',
              snippet: 'Every 30 minutes.',
            },
          ],
        },
      },
    },
  });
});

test('it waits the Retry-After time of a rate limit that Kagi answers, and then returns the search as a success', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixieOnClock({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  // off the whole seconds that nixie's own timers keep, so no timer falls due with the retry
  ctx.clock.advance(333);

  const sentAtMs = ctx.clock.now();
  const delaysBefore = ctx.clock.delays.length;
  const requestsAtMs: number[] = [];

  kagiStore.hooks.onRequest = () => {
    requestsAtMs.push(ctx.clock.now() - sentAtMs);

    return Promise.resolve();
  };

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'ferry timetable',
    url: 'https://ferries.test/manly',
    title: 'Manly ferry times',
    snippet: 'Every 30 minutes.',
    time: null,
  });

  kagiStore.hooks.failFirst = [{ status: 429, retryAfterSeconds: 2 }];

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Every 30 minutes.' },
  );

  const sending = sendClientMessage(
    api.client,
    { text: 'How do I get to Manly?' },
    'Every 30 minutes.',
  );

  await waitFor(() => {
    expect(ctx.clock.delays.slice(delaysBefore)).toContain(2000);
  });

  ctx.clock.advance(1999);

  const dueAtMs = ctx.clock.readNextDueMs();

  ctx.clock.advance(1);

  const records = await sending;

  expect({
    dueAtMs,
    requestsAtMs,
    toolCall: records.find((record) => record.kind === 'tool_result')?.toolCall,
  }).toStrictEqual({
    dueAtMs: sentAtMs + 2000,
    requestsAtMs: [0, 2000],
    toolCall: {
      callID: expect.any(String),
      runID: 'conversation',
      outcome: 'result',
      content: {
        hidden: { costUSD: 0.012 },
        result: {
          hits: [
            {
              link: 'L1',
              title: 'Manly ferry times',
              url: 'https://ferries.test/manly',
              snippet: 'Every 30 minutes.',
            },
          ],
        },
      },
    },
  });
});

test('it returns a rate limit at once with its retry time when the Retry-After of Kagi passes the time budget', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixieOnClock({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  const sentAtMs = ctx.clock.now();
  const requestsAtMs: number[] = [];

  kagiStore.hooks.failFirst = [{ status: 429, retryAfterSeconds: 600 }];

  kagiStore.hooks.onRequest = () => {
    requestsAtMs.push(ctx.clock.now() - sentAtMs);

    return Promise.resolve();
  };

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Limited.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Limited.');

  const [searched] = nixie.toolResults;

  invariant(searched);

  const result: unknown = JSON.parse(searched.result);

  expect({ requestsAtMs, result }).toStrictEqual({
    requestsAtMs: [0],
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            origin: 'provider',
            kind: 'rate_limited',
            status: 429,
            retryAfter: new Date(sentAtMs + 600_000).toISOString(),
            detail: 'Backend busy',
          }),
        },
      ],
      isError: true,
    },
  });
});

test('it stops trying a search again when the wait would pass the time budget that the deployment sets', async () => {
  const ctx = setupTest();

  const nixie = await ctx.startNixieOnClock({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 3',
      '  retry_budget_ms: 500',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  kagiStore.hooks.failWith = 503;

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  const [searched] = nixie.toolResults;

  invariant(searched);

  const result: unknown = JSON.parse(searched.result);

  expect({ requests: kagiStore.requests.findMany().length, result }).toStrictEqual({
    requests: 1,
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            origin: 'provider',
            kind: 'failed',
            status: 503,
            detail: 'Backend busy',
          }),
        },
      ],
      isError: true,
    },
  });
});

test("it cuts Kagi's message to the length that the deployment sets", async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  error_detail_chars: 5',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'web.search', input: { query: 'ferry timetable' } } },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Refused.');

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  expect(JSON.parse(searched.result)).toMatchObject({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          origin: 'provider',
          kind: 'refused',
          status: 401,
          detail: 'Unaut… [cut]',
        }),
      },
    ],
  });
});

test('it stops while it restores device packages, and asks the stopped fetch sandbox for none', async () => {
  const ctx = setupTest();
  const asked = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();

  const nixie = await ctx.startNixie({
    features: ['devices'],
    beforeStart: (_files, seed) => seed.lostDevicePackages(['chart.js@4.4.6', 'dayjs@1.11.19']),
    fetchPages: [
      {
        url: 'https://registry.npmjs.org/chart.js/-/chart.js-4.4.6.tgz',
        text: '',
        gate: () => {
          asked.resolve();

          return answered.promise;
        },
      },
    ],
  });

  await asked.promise;

  const api = await createTestClient(nixie);

  nixie.signalStop();

  // the server closes before the background work and the fetch sandbox stop
  await waitFor(async () => {
    await expect(fetch(api.url)).rejects.toThrow();
  });

  answered.resolve();

  await nixie.exited;

  const failures = nixie
    .readLogEvents()
    .filter((logged) => logged.event === 'devices.package_restore_failed');

  expect(JSON.stringify(failures)).not.toInclude('the fetch sandbox is stopped');
});
