import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ModelRequest } from '@heynixie/agent';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { openTestProcess } from '@heynixie/script-replay/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';

async function setupTest() {
  const testHost = await startAssistantTestHost([], {
    scripts: { runtime: createFakeRuntime().runtime, process: await openTestProcess() },
  });

  let nixie = testHost.nixie;
  const scripted = testHost.scripted;

  const briefs = {
    check: 'Price the sailings.',
    inner: 'Price one crossing.',
    subtask: 'Weigh the crates',
  };

  const taskName = 'Audit the day';

  // Only the thread that was sent a brief has it as a message to it.
  const isCheck = (request: ModelRequest) =>
    request.messages.some(
      (message) => message.role === 'user' && message.text.includes(briefs.check),
    );

  const isInner = (request: ModelRequest) =>
    request.messages.some(
      (message) => message.role === 'user' && message.text.includes(briefs.inner),
    );

  const isTask = (request: ModelRequest) => request.system.includes(taskName);
  const isSubtask = (request: ModelRequest) => request.system.includes(briefs.subtask);

  const isMain = (request: ModelRequest) =>
    !isCheck(request) && !isInner(request) && !isTask(request);

  const waitForScript = () =>
    waitFor(() => {
      expect(scripted.countLeft()).toBe(0);
    });

  const listToolNames = (when: (request: ModelRequest) => boolean) =>
    scripted.requests
      .find(when)
      ?.tools.map((tool) => tool.name)
      .toSorted();

  const readOnlyCard = async () => {
    const open = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done', `the questions ended ${open.kind}`);

    const [card, ...others] = open.value;

    invariant(card?.description.kind === 'drawn' && others.length === 0, 'one card is open');

    return {
      id: card.id,
      version: card.description.version,
      fields: card.description.value.fields,
    };
  };

  return {
    get nixie() {
      return nixie;
    },
    isCheck,
    isMain,
    isTask,

    // The tools that the thread was offered as it began.
    listCheckTools: () => listToolNames(isCheck),
    listInnerTools: () => listToolNames(isInner),
    listTaskTools: () => listToolNames(isTask),

    // All that the thread's first request says, or what its newest one says.
    readFirstWords: (when: (request: ModelRequest) => boolean) =>
      JSON.stringify(scripted.requests.find(when)?.messages),
    readLastWords: (when: (request: ModelRequest) => boolean) =>
      JSON.stringify(scripted.requests.findLast(when)?.messages),

    // What each tool answered, as the thread's newest request holds them.
    readResults: (when: (request: ModelRequest) => boolean) =>
      (scripted.requests.findLast(when)?.messages ?? []).flatMap((message) =>
        message.role === 'result' ? [message.text] : [],
      ),

    // Has the main chat say something, which its record then holds.
    postToMain: async (text: string) => {
      scripted.push({ when: isMain, text: 'Noted.' });

      await nixie.you.act('conversation.post', { text });

      await waitForScript();
    },

    // Has the main chat use one tool, in a turn of its own.
    useInMain: async (toolUse: ScriptedToolUse) => {
      scripted.push({ when: isMain, toolUses: [toolUse] }, { when: isMain, text: 'Done.' });

      await nixie.you.act('conversation.post', { text: 'See to it.' });

      await waitForScript();
    },

    // Has the main chat start a check with the tools, which then uses each of its own in turn.
    // Each use after the first waits for the gate.
    runCheck: async (
      tools: readonly string[],
      uses: readonly ScriptedToolUse[],
      gate: Promise<void> = Promise.resolve(),
    ) => {
      scripted.push(
        {
          when: isMain,
          toolUses: [
            {
              name: 'threads_create',
              input: { message: 'Price the sailings.', tools: [...tools], returnOn: 'none' },
            },
          ],
        },
        ...uses.map((use, index) => ({
          when: isCheck,
          toolUses: [use],
          ...(index === 0 ? {} : { gate }),
        })),
        { when: isCheck, text: 'I looked.' },
        { when: isMain, text: 'I started a check.' },
        ...(uses.some((use) => use.name === 'threads_create')
          ? [{ when: isInner, text: 'Priced.' }]
          : []),
      );

      await nixie.you.act('conversation.post', { text: 'Compare the sailings.' });

      await waitForScript();
    },

    // Has the main chat start a check with the tools, which uses one and then fails at its next request.
    failCheck: async (tools: readonly string[], use: ScriptedToolUse) => {
      scripted.push(
        {
          when: isMain,
          toolUses: [
            {
              name: 'threads_create',
              input: { message: briefs.check, tools: [...tools], returnOn: 'none' },
            },
          ],
        },
        { when: isCheck, toolUses: [use] },
        { when: isCheck, fail: { error: 'invalid_request', detail: 'the request is malformed' } },
        { when: isMain, text: 'I started a check.' },
      );

      await nixie.you.act('conversation.post', { text: 'Compare the sailings.' });

      await waitForScript();

      await waitFor(async () => {
        const found = await nixie.you.act('conversation.find', {});

        expect(found).toMatchObject({
          value: { items: expect.arrayContaining([expect.objectContaining({ state: 'failed' })]) },
        });
      });
    },

    // Stops nixie, and starts it again on the same store.
    restart: async () => {
      await nixie.stop({ graceMs: 0 });

      const started = await startInlineNixie(
        {
          dataPath: join(testHost.folder, 'nixie.db'),
          rootKeyPath: join(testHost.folder, 'root.key'),
          homeZone: 'UTC',
        },
        {
          clock: testHost.clock,
          ids: systemIDs,
          log: throwHookFailure,
          model: testHost.model,
          scripts: { runtime: createFakeRuntime().runtime, process: await openTestProcess() },
        },
      );

      invariant(started.kind === 'started', `the restart ended ${JSON.stringify(started)}`);

      testHost.replaceHost(started.nixie);

      nixie = started.nixie;
    },

    // The fields of the one open card, as it is drawn now.
    readCardFields: async () => {
      const card = await readOnlyCard();

      return card.fields;
    },
    approveCard: async () => {
      const card = await readOnlyCard();

      const answered = await nixie.you.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.version,
      });

      invariant(answered.kind === 'done', `the answer ended ${answered.kind}`);
    },

    // Creates a task with no tools, which rests until a message.
    createRestingTask: async () => {
      const created = await nixie.you.act('tasks.create', {
        name: 'Audit the day',
        brief: 'Say how the day went.',
        ongoing: true,
        actions: [],
        report: 'none',
      });

      invariant(created.kind === 'done', `the create ended ${JSON.stringify(created)}`);

      return created.value.taskID;
    },

    // Has the main chat start a blind check, which then tries a tool it was never offered.
    runBlindCheck: async (use: ScriptedToolUse) => {
      scripted.push(
        {
          when: isMain,
          toolUses: [
            {
              name: 'threads_create',
              input: { message: briefs.check, blind: true, returnOn: 'none' },
            },
          ],
        },
        { when: isCheck, toolUses: [use] },
        { when: isCheck, text: 'I looked.' },
        { when: isMain, text: 'I started a check.' },
      );

      await nixie.you.act('conversation.post', { text: 'Compare the sailings.' });

      await waitForScript();
    },

    // Runs a task with the tools, which then uses each of its own in turn.
    runTask: async (actions: readonly string[], uses: readonly ScriptedToolUse[]) => {
      scripted.push(...uses.map((use) => ({ when: isTask, toolUses: [use] })), {
        when: isTask,
        text: 'I looked.',
      });

      const created = await nixie.you.act('tasks.create', {
        name: 'Audit the day',
        brief: 'Say how the day went.',
        actions: [...actions],
        report: 'none',
      });

      invariant(created.kind === 'done', `the create ended ${JSON.stringify(created)}`);

      await waitForScript();

      return created.value.taskID;
    },

    // The thread of the task's one run.
    readRunThread: async () => {
      const listed = await nixie.you.act('tasks.runs', {});

      invariant(listed.kind === 'done', `the run list ended ${listed.kind}`);

      const [run] = listed.value.runs;

      invariant(run !== undefined, 'the task ran');

      return run.threadID;
    },

    // The ID of the main chat's message that says the words.
    readMainMessage: async (words: string) => {
      const read = await nixie.you.act('conversation.read', {});

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      const said = read.value.find(
        (message) => message.state === 'present' && message.text === words,
      );

      invariant(said !== undefined, 'the main chat holds the message');

      return said.messageID;
    },
    readTasks: async () => {
      const listed = await nixie.you.act('tasks.list', { include: 'all' });

      invariant(listed.kind === 'done', `the task list ended ${listed.kind}`);

      return listed.value.tasks;
    },

    // Has the task use each tool in turn, then end.
    scriptTask: (...uses: readonly ScriptedToolUse[]) => {
      scripted.push(...uses.map((use) => ({ when: isTask, toolUses: [use] })), {
        when: isTask,
        text: 'All is well.',
      });
    },

    // Has a task that another one creates work until the gate opens.
    scriptSubtask: (gate: Promise<void>) => {
      scripted.push({ when: isSubtask, gate, text: 'All weighed.' });
    },

    // A script that keeps the newest message of its caller's own thread, then does more with it.
    makeKeep: (title: string, more = 'return kept'): ScriptedToolUse => ({
      name: 'execute',
      input: {
        code: [
          "const read = await nixie.log.read({ include: ['user', 'assistant', 'others'] })",
          'const id = read.entries.at(-1).messageID',
          `const kept = await nixie.moments.keep({ first: id, last: id, title: '${title}' })`,
          more,
        ].join('\n'),
      },
    }),

    // Has the user write in the thread of the one check, whose follow-up then uses each tool in turn.
    // Returns what each tool answered.
    sendToCheck: async (message: string, uses: readonly ScriptedToolUse[]) => {
      const found = await nixie.you.act('conversation.find', {});

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const thread = found.value.items.find((item) => item.threadID !== 'conversation');

      invariant(thread !== undefined, 'the check has a thread');

      const isFollowUp = (request: ModelRequest) =>
        JSON.stringify(request.messages).includes(message);

      scripted.push(...uses.map((use) => ({ when: isFollowUp, toolUses: [use] })), {
        when: isFollowUp,
        text: 'I looked again.',
      });

      const sent = await nixie.you.act('conversation.send', {
        threadID: thread.threadID,
        message,
      });

      invariant(sent.kind === 'done', `the send ended ${sent.kind}`);

      await waitForScript();

      const results = scripted.requests
        .findLast(isFollowUp)
        ?.messages.flatMap((said) => (said.role === 'result' ? [said.text] : []));

      return results?.slice(-uses.length);
    },

    // Lets nixie act only once the user says so.
    askBefore: async (operation: string) => {
      const written = await nixie.you.act('rules.change', {
        kind: 'write',
        body: { name: `ask ${operation}`, ruling: 'ask', effects: [operation] },
      });

      invariant(written.kind === 'done', `the rule ended ${written.kind}`);
    },
    waitForProposal: () =>
      waitFor(async () => {
        const open = await nixie.you.act('kernel.questions', { state: 'open' });

        expect(open).toMatchObject({ value: [expect.anything()] });
      }),

    // The one moment that nixie holds, as the user finds it.
    readOnlyMoment: async () => {
      const found = await nixie.you.act('moments.find', {});

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const [only, ...others] = found.value.moments;

      invariant(only !== undefined && others.length === 0, 'nixie holds one moment');

      return only;
    },
    waitForScript,
  };
}

test('it gives a task that a check starts only what the check has', async () => {
  const ctx = await setupTest();

  ctx.scriptTask();

  await ctx.runCheck(
    ['tasks_create'],
    [{ name: 'tasks_create', input: { name: 'Audit the day', brief: 'Say how it went.' } }],
  );

  expect(ctx.listTaskTools()).toStrictEqual([
    'proposals_withdraw',
    'results_read',
    'tasks_message',
    'time_now',
    'turn_end_silently',
  ]);
});

test('it shows on the card of a task that a check starts only what the check can give it', async () => {
  const ctx = await setupTest();

  await ctx.askBefore('tasks.create');

  await ctx.runCheck(
    ['tasks_create', 'notebook_read'],
    [{ name: 'tasks_create', input: { name: 'Audit the day', brief: 'Say how it went.' } }],
  );

  const open = await ctx.nixie.you.act('kernel.questions', { state: 'open' });

  expect(open).toMatchObject({
    value: [
      {
        description: {
          value: {
            fields: [
              { label: 'Name', value: 'Audit the day' },
              { label: 'Brief', value: 'Say how it went.' },
              { label: 'Tools', value: 'notebook.read' },
              { label: 'Reads the memory', value: 'No' },
            ],
          },
        },
      },
    ],
  });
});

test('it gives a task only what its check had when you approve it after the check failed', async () => {
  const ctx = await setupTest();

  await ctx.askBefore('tasks.create');

  await ctx.failCheck(['tasks_create', 'notebook_read'], {
    name: 'tasks_create',
    input: { name: 'Audit the day', brief: 'Say how it went.', ongoing: true },
  });

  const card = await ctx.readCardFields();

  await ctx.approveCard();

  const tasks = await ctx.readTasks();

  expect({ card, tasks }).toMatchObject({
    card: [
      { label: 'Name', value: 'Audit the day' },
      { label: 'Brief', value: 'Say how it went.' },
      { label: 'Tools', value: 'notebook.read' },
      { label: 'Reads the memory', value: 'No' },
    ],
    tasks: [{ name: 'Audit the day', tools: ['notebook_read'] }],
  });
});

test('it gives a task only what its failed check had when nixie restarts before you approve it', async () => {
  const ctx = await setupTest();

  await ctx.askBefore('tasks.create');

  await ctx.failCheck(['tasks_create', 'notebook_read'], {
    name: 'tasks_create',
    input: { name: 'Audit the day', brief: 'Say how it went.', ongoing: true },
  });

  await ctx.restart();

  const card = await ctx.readCardFields();

  await ctx.approveCard();

  const tasks = await ctx.readTasks();

  expect({ card, tasks }).toMatchObject({
    card: [
      { label: 'Name', value: 'Audit the day' },
      { label: 'Brief', value: 'Say how it went.' },
      { label: 'Tools', value: 'notebook.read' },
      { label: 'Reads the memory', value: 'No' },
    ],
    tasks: [{ name: 'Audit the day', tools: ['notebook_read'] }],
  });
});

test('it gives a check that a check starts only what the first one has', async () => {
  const ctx = await setupTest();

  await ctx.runCheck(
    ['threads_create'],
    [{ name: 'threads_create', input: { message: 'Price one crossing.', returnOn: 'none' } }],
  );

  const outer = ctx.listCheckTools();

  expect(outer).toContain('threads_create');
  expect(outer).not.toContain('memory_recall');
  expect(ctx.listInnerTools()).toStrictEqual(outer);
});

test('it starts no task with a tool that the check does not have', async () => {
  const ctx = await setupTest();

  await ctx.runCheck(
    ['tasks_create'],
    [
      {
        name: 'tasks_create',
        input: { name: 'Audit the day', brief: 'Say how it went.', actions: ['notebook_write'] },
      },
    ],
  );

  const tasks = await ctx.readTasks();

  expect(tasks).toStrictEqual([]);
  expect(ctx.readLastWords(ctx.isCheck)).toContain('Work gives a task only what it has itself');
});

test('it shows a task none of the main chat, by thread, by search or by message', async () => {
  const ctx = await setupTest();

  await ctx.postToMain('The gate code is Marmalade.');

  const messageID = await ctx.readMainMessage('The gate code is Marmalade.');

  await ctx.runTask(
    ['log_read'],
    [
      { name: 'log_read', input: { threadID: 'conversation' } },
      { name: 'log_read', input: { threadID: 'conversation', query: 'gate code' } },
      { name: 'log_read', input: { messageID } },
    ],
  );

  const read = ctx.readLastWords(ctx.isTask);

  expect(read).not.toContain('Marmalade');
  expect(read.split('There is no such thread.')).toHaveLength(3);
  expect(read).toContain('There is no message with words under that ID.');
});

test('it shows the main chat its own message by ID', async () => {
  const ctx = await setupTest();

  await ctx.postToMain('The gate code is Marmalade.');

  const messageID = await ctx.readMainMessage('The gate code is Marmalade.');

  await ctx.useInMain({ name: 'log_read', input: { messageID } });

  expect(ctx.readLastWords(ctx.isMain).split('Marmalade')).toHaveLength(3);
});

test('it lets no check give a task what the check does not have', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createRestingTask();

  await ctx.runCheck(
    ['tasks_change'],
    [{ name: 'tasks_change', input: { taskID, actions: ['notebook_write'] } }],
  );

  const [task] = await ctx.readTasks();

  expect({ tools: task?.tools, words: ctx.readLastWords(ctx.isCheck) }).toStrictEqual({
    tools: [],
    words: expect.stringContaining('Work gives a task only what it has itself'),
  });
});

test('it shows a check none of the main chat', async () => {
  const ctx = await setupTest();

  await ctx.postToMain('The gate code is Marmalade.');
  await ctx.runCheck(['log_read'], [{ name: 'log_read', input: { threadID: 'conversation' } }]);

  const read = ctx.readLastWords(ctx.isCheck);

  expect(read).not.toContain('Marmalade');
  expect(read).toContain('There is no such thread.');
});

test('it shows the main chat the record of a task', async () => {
  const ctx = await setupTest();

  await ctx.runTask([], []);

  const threadID = await ctx.readRunThread();

  await ctx.useInMain({ name: 'log_read', input: { threadID } });

  expect(ctx.readLastWords(ctx.isMain)).toContain('I looked.');
});

test('it holds a script of a check to what the check has', async () => {
  const ctx = await setupTest();

  await ctx.postToMain('The gate code is Marmalade.');

  await ctx.runCheck(
    ['execute', 'log_read'],
    [
      {
        name: 'execute',
        input: { code: "return nixie.log.read({ threadID: 'conversation' })" },
      },
      { name: 'execute', input: { code: "return nixie.notebook.find({ query: 'gate' })" } },
      { name: 'execute', input: { code: 'return nixie.scripts.help({})' } },
    ],
  );

  const [record, notes, help] = ctx.readResults(ctx.isCheck);

  expect(record).toContain('There is no such thread.');
  expect(notes).toContain("It uses nixie.notebook.find on line 1, which nixie doesn't have.");
  expect(help).toContain('The areas are log.');
});

test('it gives a task that a script of a check starts only what the check has', async () => {
  const ctx = await setupTest();

  ctx.scriptTask();

  await ctx.runCheck(
    ['execute', 'tasks_create'],
    [
      {
        name: 'execute',
        input: {
          code: "return nixie.tasks.create({ name: 'Audit the day', brief: 'Say how it went.' })",
        },
      },
    ],
  );

  expect(ctx.listTaskTools()).toStrictEqual([
    'execute',
    'execute_result',
    'execute_stop',
    'proposals_withdraw',
    'results_read',
    'tasks_message',
    'time_now',
    'turn_end_silently',
  ]);
});

test('it lists a proposal of the main chat there, and to no check', async () => {
  const ctx = await setupTest();

  await ctx.useInMain({
    name: 'instructions_edit',
    input: {
      prompt: 'session',
      part: 'conversation',
      version: null,
      append: 'Quote each fare in Periwinkle.',
      reason: 'It is the house style.',
    },
  });

  await ctx.useInMain({ name: 'proposals_list', input: {} });

  const main = ctx.readResults(ctx.isMain).at(-1);

  await ctx.runCheck(
    ['execute', 'proposals_list'],
    [
      { name: 'proposals_list', input: {} },
      { name: 'execute', input: { code: 'return nixie.proposals.list({})' } },
    ],
  );

  const [byTool, byScript] = ctx.readResults(ctx.isCheck);

  expect(main).toContain('"tool":"instructions_edit"');
  expect(byTool).toBe('{"proposals":[]}');
  expect(byScript).toContain('\n{"proposals":[]}\n');
});

test('it tells a check with no tools nothing of memory, skills or moments', async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('memory.remember', {
    gist: 'the bike',
    topic: 'Misc',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    text: 'The bike is Tangerine.',
    subject: 'owner',
    isPinned: true,
  });

  await ctx.nixie.you.act('skills.write', {
    name: 'fare-rules',
    files: [
      {
        path: 'SKILL.md',
        text: '---\nname: fare-rules\ndescription: The Periwinkle fare rules.\n---\nAsk.\n',
      },
    ],
  });

  await ctx.runCheck([], []);

  const main = ctx.readFirstWords(ctx.isMain);
  const check = ctx.readFirstWords(ctx.isCheck);
  const words = ['Tangerine', 'Periwinkle', 'Moments', 'failed'];

  expect({
    main: words.filter((word) => main.includes(word)),
    check: words.filter((word) => check.includes(word)),
  }).toStrictEqual({ main: ['Tangerine', 'Periwinkle', 'Moments'], check: [] });
});

test('it brings memory to a check that may recall it', async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('memory.remember', {
    gist: 'the bike',
    topic: 'Misc',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    text: 'The bike is Tangerine.',
    subject: 'owner',
    isPinned: true,
  });

  await ctx.runCheck(['memory_recall'], []);

  expect(ctx.readFirstWords(ctx.isCheck)).toContain('Tangerine');
});

test('it gives a blind check no tool, no memory and none of the main chat', async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('memory.remember', {
    gist: 'the bike',
    topic: 'Misc',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    text: 'The bike is Tangerine.',
    subject: 'owner',
    isPinned: true,
  });

  await ctx.postToMain('The gate code is Marmalade.');
  await ctx.runBlindCheck({ name: 'log_read', input: { threadID: 'conversation' } });

  const read = ctx.readLastWords(ctx.isCheck);

  expect({
    tools: ctx.listCheckTools(),
    leaked: ['Tangerine', 'Marmalade'].filter((word) => read.includes(word)),
    results: ctx.readResults(ctx.isCheck),
  }).toStrictEqual({
    tools: ['turn_end_silently'],
    leaked: [],
    results: [expect.any(String)],
  });
});

test('it brings memory to a task with no list of tools, as before', async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('memory.remember', {
    gist: 'the bike',
    topic: 'Misc',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    text: 'The bike is Tangerine.',
    subject: 'owner',
    isPinned: true,
  });

  ctx.scriptTask();

  await ctx.nixie.you.act('tasks.create', {
    name: 'Audit the day',
    brief: 'Say how the day went.',
    report: 'none',
  });

  await ctx.waitForScript();

  expect(ctx.readFirstWords(ctx.isTask)).toContain('Tangerine');
});

test("it shows a check's moment to the check and to you, and to no other work", async () => {
  const ctx = await setupTest();

  await ctx.runCheck(
    ['execute', 'log_read', 'moments_keep', 'moments_find'],
    [ctx.makeKeep('Tangerine fares'), { name: 'moments_find', input: {} }],
  );

  const own = ctx.readResults(ctx.isCheck).at(-1);

  const kept = await ctx.readOnlyMoment();

  const uses = [
    { name: 'moments_find', input: {} },
    { name: 'moments_read', input: { momentID: kept.momentID } },
    { name: 'moments_retire', input: { momentID: kept.momentID, version: 1 } },
  ];

  const names = uses.map((use) => use.name);

  await ctx.runCheck(names, uses);
  await ctx.runTask(names, uses);

  for (const use of uses) {
    await ctx.useInMain(use);
  }

  const after = await ctx.readOnlyMoment();

  const hidden = [
    expect.stringContaining('"moments":[]'),
    'There is no moment with that ID.',
    'There is no moment with that ID.',
  ];

  expect(own).toContain('Tangerine fares');

  expect({
    check: ctx.readResults(ctx.isCheck),
    task: ctx.readResults(ctx.isTask),
    main: ctx.readResults(ctx.isMain).slice(-3),
  }).toStrictEqual({ check: hidden, task: hidden, main: hidden });

  expect(ctx.readLastWords(ctx.isMain)).not.toContain('Tangerine');
  expect(after).toStrictEqual(kept);
});

test("it lists a check's moment among the actions to you, and to no other work", async () => {
  const ctx = await setupTest();

  const use = { name: 'actions_list', input: { query: 'Keep a stretch' } };

  await ctx.runCheck(
    ['execute', 'log_read', 'moments_keep', 'actions_list'],
    [ctx.makeKeep('Tangerine fares'), use],
  );

  const own = ctx.readResults(ctx.isCheck).at(-1);

  await ctx.runCheck(['actions_list'], [use]);
  await ctx.runTask(['actions_list'], [use]);
  await ctx.useInMain(use);

  const yours = await ctx.nixie.you.act('kernel.activity', { query: 'Tangerine fares' });

  invariant(yours.kind === 'done', `your read ended ${yours.kind}`);

  expect({
    own,
    check: ctx.readResults(ctx.isCheck).map((text) => text.includes('Tangerine')),
    task: ctx.readResults(ctx.isTask).map((text) => text.includes('Tangerine')),
    main: ctx.readResults(ctx.isMain).at(-1)?.includes('Tangerine'),
    yours: yours.value.records.map((record) => record.operation),
  }).toStrictEqual({
    own: expect.stringContaining('Tangerine fares'),
    check: [false],
    task: [false],
    main: false,
    yours: expect.arrayContaining(['moments.keep']),
  });
});

test("it shows a check's moment to no follow-up in its thread", async () => {
  const ctx = await setupTest();

  await ctx.runCheck(
    ['execute', 'log_read', 'moments_keep', 'moments_find', 'moments_read'],
    [ctx.makeKeep('Tangerine fares')],
  );

  const kept = await ctx.readOnlyMoment();

  const refused = await ctx.sendToCheck('Say that again.', [
    { name: 'moments_find', input: {} },
    { name: 'moments_read', input: { momentID: kept.momentID, include: 'all' } },
  ]);

  expect(refused).toStrictEqual([
    expect.stringContaining('"moments":[]'),
    'There is no moment with that ID.',
  ]);
});

test("it shows a moment of the main chat to a task and to a check, and tells the main chat of a task's", async () => {
  const ctx = await setupTest();

  await ctx.postToMain('The gate code is Marmalade.');
  await ctx.useInMain(ctx.makeKeep('Tangerine fares'));

  const kept = await ctx.readOnlyMoment();

  const read = { name: 'moments_read', input: { momentID: kept.momentID } };

  await ctx.runCheck(['moments_read'], [read]);

  await ctx.runTask(
    ['execute', 'log_read', 'moments_keep', 'moments_read'],
    [read, ctx.makeKeep('Periwinkle berths')],
  );

  await ctx.useInMain({ name: 'moments_find', input: {} });

  expect(ctx.readResults(ctx.isCheck)).toStrictEqual([expect.stringContaining('Tangerine fares')]);
  expect(ctx.readResults(ctx.isTask).at(0)).toContain('Tangerine fares');
  expect(ctx.readResults(ctx.isMain).at(-1)).toContain('Periwinkle berths');
  expect(ctx.readLastWords(ctx.isMain).split('Periwinkle berths')).toHaveLength(3);
});

test("it leaves a check's moment off a memory that the main chat recalls", async () => {
  const ctx = await setupTest();

  await ctx.nixie.you.act('memory.remember', {
    gist: 'the bike',
    topic: 'Misc',
    sourceIDs: [{ type: 'threads.thread', id: 'conversation' }],
    text: 'The bike is Tangerine.',
    subject: 'owner',
  });

  const recall = { name: 'memory_recall', input: { query: 'bike' } };

  await ctx.runCheck(
    ['execute', 'log_read', 'moments_keep', 'moments_read', 'moments_link', 'memory_recall'],
    [
      ctx.makeKeep(
        'Periwinkle berths',
        [
          "const { items } = await nixie.memory.recall({ query: 'bike' })",
          'return nixie.moments.link({ momentID: kept.momentID, itemID: items[0].itemID })',
        ].join('\n'),
      ),
      recall,
    ],
  );

  await ctx.useInMain(recall);

  const main = ctx.readResults(ctx.isMain).at(-1);

  expect(ctx.readResults(ctx.isCheck).at(-1)).toContain('Periwinkle berths');
  expect(main).toContain('Tangerine');
  expect(main).not.toContain('Periwinkle');
});

test('it shows the record of a task to the check that asked for it, and to no other chat', async () => {
  const ctx = await setupTest();

  const tools = ['execute', 'log_read', 'tasks_create', 'tasks_list', 'tasks_read'];

  // A script that reads the thread of the one task.
  const read = {
    name: 'execute',
    input: {
      code: [
        "const listed = await nixie.tasks.list({ include: 'all' })",
        'const task = await nixie.tasks.read({ taskID: listed.tasks[0].taskID })',
        "const include = ['user', 'assistant', 'others']",
        'return nixie.log.read({ threadID: task.threadID, include })',
      ].join('\n'),
    },
  };

  ctx.scriptTask();

  await ctx.runCheck(tools, [
    {
      name: 'tasks_create',
      input: { name: 'Audit the day', brief: 'Count the Tangerine crates.', report: 'none' },
    },
    read,
  ]);

  const own = ctx.readResults(ctx.isCheck).at(-1);

  await ctx.runCheck(tools, [read]);
  await ctx.useInMain(read);

  expect(own).toContain('Count the Tangerine crates.');

  expect(ctx.readResults(ctx.isCheck)).toStrictEqual([
    expect.stringContaining('There is no such thread.'),
  ]);

  expect(ctx.readResults(ctx.isMain).at(-1)).toContain('There is no such thread.');
});

test('it shows the record of a task to the task that asked for it', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  // The new task works until the gate opens, so the list shows the thread it works in.
  ctx.scriptSubtask(gate.promise);

  await ctx.runTask(
    ['execute', 'log_read', 'tasks_create', 'tasks_list'],
    [
      {
        name: 'tasks_create',
        input: { name: 'Weigh the crates', brief: 'Weigh the Tangerine crates.', report: 'none' },
      },
      {
        name: 'execute',
        input: {
          code: [
            'const listed = await nixie.tasks.list({})',
            "const task = listed.tasks.find((one) => one.name === 'Weigh the crates')",
            "const include = ['user', 'assistant', 'others']",
            'return nixie.log.read({ threadID: task.run.threadID, include })',
          ].join('\n'),
        },
      },
    ],
  );

  gate.resolve();

  expect(ctx.readResults(ctx.isTask).at(-1)).toContain('Weigh the Tangerine crates.');
});

test('it lets no check turn on the memory of a task that has no tools', async () => {
  const ctx = await setupTest();
  const taskID = await ctx.createRestingTask();

  await ctx.nixie.you.act('tasks.change', { taskID, context: { memory: false } });

  await ctx.runCheck(
    ['tasks_change'],
    [{ name: 'tasks_change', input: { taskID, context: { memory: true } } }],
  );

  const read = await ctx.nixie.you.act('tasks.read', { taskID });

  expect({ read, words: ctx.readLastWords(ctx.isCheck) }).toMatchObject({
    read: { value: { context: { memory: false } } },
    words: expect.stringContaining(
      'Work gives a task only what it has itself, and it has no memory.',
    ),
  });
});

test('it lists the proposal of a task to the check that asked for the task, and to you, but not to the main chat', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  await ctx.askBefore('notebook.write');

  ctx.scriptTask({ name: 'notebook_write', input: { title: 'Periwinkle', body: 'Two crates.' } });

  const checked = ctx.runCheck(
    ['notebook_write', 'proposals_list', 'tasks_create'],
    [
      {
        name: 'tasks_create',
        input: {
          name: 'Audit the day',
          brief: 'Say how the day went.',
          actions: ['notebook_write'],
          report: 'none',
        },
      },
      { name: 'proposals_list', input: {} },
    ],
    gate.promise,
  );

  await ctx.waitForProposal();

  gate.resolve();

  await checked;

  await ctx.useInMain({ name: 'proposals_list', input: {} });

  const yours = await ctx.nixie.you.act('tasks.questions', {});

  expect(ctx.readResults(ctx.isCheck).at(-1)).toContain('"task":"Audit the day"');
  expect(yours).toMatchObject({ value: { proposals: [{ task: 'Audit the day' }] } });
  expect(ctx.readResults(ctx.isMain).at(-1)).toBe('{"proposals":[]}');
});

test("it lists to the main chat what its own task did, and nothing that a check's task did", async () => {
  const ctx = await setupTest();

  const list = { name: 'actions_list', input: {} };

  ctx.scriptTask({ name: 'notebook_write', input: { title: 'Periwinkle', body: 'Two crates.' } });

  await ctx.runCheck(
    ['notebook_write', 'tasks_create'],
    [
      {
        name: 'tasks_create',
        input: {
          name: 'Audit the day',
          brief: 'Say how the day went.',
          actions: ['notebook_write'],
          report: 'none',
        },
      },
    ],
  );

  await ctx.useInMain(list);

  const before = ctx.readResults(ctx.isMain).at(-1);

  await ctx.runTask(
    ['notebook_write'],
    [{ name: 'notebook_write', input: { title: 'Marmalade', body: 'Three crates.' } }],
  );

  await ctx.useInMain(list);

  const written = '"operation":"notebook.write"';

  expect(before).not.toContain(written);
  expect(ctx.readResults(ctx.isMain).at(-1)?.split(written)).toHaveLength(2);
});

test("it lists what a check's task did to the check, and not to the main chat, once you forget the task", async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();
  const list = { name: 'actions_list', input: {} };

  ctx.scriptTask({ name: 'notebook_write', input: { title: 'Periwinkle', body: 'Two crates.' } });

  // The check reads the list only once the gate opens, after the forget.
  const checked = ctx.runCheck(
    ['actions_list', 'notebook_write', 'tasks_create'],
    [
      {
        name: 'tasks_create',
        input: {
          name: 'Audit the day',
          brief: 'Say how the day went.',
          actions: ['notebook_write'],
          report: 'none',
        },
      },
      list,
    ],
    gate.promise,
  );

  await waitFor(async () => {
    const tasks = await ctx.readTasks();

    expect(tasks).toMatchObject([{ state: 'done' }]);
  });

  const [task] = await ctx.readTasks();

  invariant(task !== undefined, 'the check started a task');

  const forgotten = await ctx.nixie.you.act('tasks.forget', { taskID: task.taskID });

  invariant(forgotten.kind === 'done', `the forget ended ${forgotten.kind}`);

  gate.resolve();

  await checked;

  await ctx.useInMain(list);

  const written = '"operation":"notebook.write"';

  expect({
    check: ctx.readResults(ctx.isCheck).at(-1)?.includes(written),
    main: ctx.readResults(ctx.isMain).at(-1)?.includes(written),
  }).toStrictEqual({ check: true, main: false });
});
