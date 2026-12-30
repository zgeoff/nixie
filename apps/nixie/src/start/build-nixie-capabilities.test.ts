import { expect, test } from 'bun:test';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildListedNixie } from './build-listed-nixie.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { CONTEXT_OPERATIONS } from './constants.ts';
import { listNixieTaskTools } from './test-utils/list-nixie-task-tools.ts';

function setupTest() {
  const listed = buildListedNixie();

  return {
    build: (hasCode: boolean, hasScripts = false, hasRenderer = true, hasComputer = false) =>
      buildNixieCapabilities({
        hasCode,
        hasComputer,
        hasScripts,
        hasRenderer,
        features: listed.plan.features,
      }),
    readTaskToolNames: () => listNixieTaskTools().map((tool) => tool.name),
    readTaskToolNamesWith: (rows: Readonly<Record<string, readonly string[]>>) =>
      listNixieTaskTools(() => ({ features: [], rows })).map((tool) => tool.name),
    startHost: (withCodeRunner: boolean) => {
      const fake = createFakeCodeRuntime(runFakeLines);

      const options = withCodeRunner
        ? { codeRunner: { runtime: fake.runtime, image: 'code-test' } }
        : {};

      return startAssistantTestHost(
        [
          { text: 'Compared.', when: (request) => request.system.includes('Compare kettles') },
          { text: 'Noted.', when: (request) => !request.system.includes('Compare kettles') },

          // for the turn the task's report wakes, on its own or with the post
          { text: 'Thanks.', when: (request) => !request.system.includes('Compare kettles') },
        ],
        options,
      );
    },
  };
}

test.each([true, false])(
  'it gives chat and background work shared tools with a code runner set to %s',
  async (hasCode) => {
    const ctx = setupTest();

    const testHost = await ctx.startHost(hasCode);

    await testHost.nixie.you.act('tasks.create', {
      name: 'Compare kettles',
      brief: 'Compare three kettles and report the quietest.',
    });

    await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic.' });

    const toolNames = await waitFor(() => {
      const named = {
        conversation: testHost.scripted.requests
          .find((request) => !request.system.includes('Compare kettles'))
          ?.tools.map((tool) => tool.name),
        task: testHost.scripted.requests
          .find((request) => request.system.includes('Compare kettles'))
          ?.tools.map((tool) => tool.name),
      };

      expect(named).toStrictEqual({ conversation: expect.any(Array), task: expect.any(Array) });

      return named;
    });

    const shared = [
      'agents_list',
      'devices_issue_code',
      'files_list',
      'health_read',
      'log_read_result',
      'models_read',
      'notifications_change_settings',
      'proposals_list',
      'rules_list_all',
      'spending_read',
      'vault_read_entries',
    ];

    for (const names of [toolNames.conversation, toolNames.task]) {
      expect(names).toIncludeAllMembers(shared);
      expect(names).not.toIncludeAnyMembers(['devices_revoke_passkey', 'secrets_reveal']);
      expect(names?.includes('code_run')).toBe(hasCode);
    }
  },
);

test('it lets a task be granted the new setup and inspection tools', () => {
  const ctx = setupTest();

  expect(ctx.readTaskToolNames()).toIncludeAllMembers([
    'coding_connect',
    'computer_read',
    'files_open',
    'notifications_read',
    'rules_list_all',
    'spending_read',
  ]);
});

test("it lets a task be granted a test feature's tool that the test's own row gives tasks", () => {
  const ctx = setupTest();

  expect(ctx.readTaskToolNamesWith({ 'garden.read': ['tasks'] }).at(-1)).toBe('garden_read');
});

test('it lists no group of a feature that is off', async () => {
  const ctx = setupTest();

  const testHost = await ctx.startHost(false);

  // The first model loads every tool, and the second gets the rest by group.
  await testHost.nixie.you.act('models.choose', {
    conversation: { provider: 'shed', model: 'orchard-small' },
  });

  await testHost.nixie.you.act('conversation.post', { text: 'Plant the garlic.' });

  const request = await waitFor(() => {
    const [first] = testHost.scripted.requests;

    invariant(first !== undefined, 'the model has no request yet');

    return first;
  });

  const listed = JSON.stringify(request);

  expect({
    notebook: listed.includes('- notebook: '),
    code: listed.includes('- code: '),
    names: ['code_run', 'files_send'].filter((name) => listed.includes(name)),
  }).toStrictEqual({ notebook: true, code: true, names: ['files_send'] });
});

test('it gives chat, background work and calls the same reach outside the task-specific operations', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true, true, true, true);

  const ordinarySchedules = [
    'conversation.schedule',
    'conversation.list-schedules',
    'conversation.edit-schedule',
    'conversation.cancel-schedule',
  ];

  const [chat, task, call] = ['conversation', 'tasks', 'calls'].map((kind) =>
    capabilities
      .forKind(kind)
      .filter(
        (name) =>
          !name.startsWith('tasks.') &&
          name !== 'calls.goodbye' &&
          !ordinarySchedules.includes(name),
      ),
  );

  expect(capabilities.forKind('conversation')).toIncludeAllMembers(ordinarySchedules);
  expect(capabilities.forKind('calls')).toIncludeAllMembers(ordinarySchedules);
  expect(capabilities.forKind('tasks')).not.toIncludeAnyMembers(ordinarySchedules);
  expect(task).toStrictEqual(chat);
  expect(call).toStrictEqual(chat);
  expect(capabilities.forKind('calls')).toIncludeAllMembers(['calls.goodbye', 'tasks.message']);
  expect(capabilities.forKind('calls')).not.toIncludeAnyMembers(['tasks.end', 'tasks.send']);
  expect(capabilities.forKind('tasks')).toIncludeAllMembers(['tasks.end', 'tasks.send']);
  expect(capabilities.forKind('tasks')).not.toIncludeAnyMembers(['calls.goodbye', 'tasks.message']);
});

test('it keeps code runs from the conversation and a task with no code runner, and lets both send you a file', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(false);

  expect({
    conversation: capabilities.forKind('conversation').filter((name) => name.startsWith('code.')),
    tasks: capabilities.forKind('tasks').filter((name) => name.startsWith('code.')),
    you: capabilities.forKind('you').filter((name) => name.startsWith('code.')),
  }).toStrictEqual({
    conversation: ['code.send-file', 'code.forget', 'code.read-sent'],
    tasks: ['code.send-file', 'code.forget', 'code.read-sent'],
    you: ['code.run', 'code.send-file', 'code.forget', 'code.read-sent'],
  });
});

test('it keeps from you only a change of the notebook, what a task, the host command and sign-in do, starting and steering a coding session, using the computer, starting a script, taking back a question, proposing a place, sending, reading and forgetting a text, reading back what tools returned, a fetch and a search of the web, reading and writing the mail of its own mailbox, the rules that nixie suggests or asks for as a task starts, a push to a browser, a ring, a brief, the list and a goodbye of a call, the triggers a wait names, a question about a recording, the work in your Google accounts and their state as a turn begins, the look at a picture, and the work on the pictures of the library, which only a model needs', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const yours = new Set(capabilities.forKind('you'));

  expect(capabilities.rows.filter((name) => !yours.has(name))).toStrictEqual([
    'notebook.write',
    'notebook.edit',
    'notebook.edit-checklist',
    'notebook.link',
    'notebook.unlink',
    'notebook.retire',
    'notebook.restore',
    'notebook.walk',
    'time.at',
    'time.repeats',
    'conversation.quiet',
    'moments.keep',
    'moments.reflect',
    'moments.retire',
    'moments.restore',
    'screens.changed',
    'images.draw',
    'images.import',
    'images.name',
    'images.pin',
    'images.unpin',
    'images.profiles',
    'coding.start',
    'coding.steer',
    'coding.choose',
    'coding.watch',
    'coding.find-sessions',
    'computer.browser-open',
    'computer.browser-navigate',
    'computer.browser-reload',
    'computer.browser-read',
    'computer.browser-screenshot',
    'computer.browser-scroll',
    'computer.browser-click',
    'computer.browser-fill',
    'computer.browser-download',
    'computer.browser-upload',
    'computer.browser-close',
    'computer.screenshot',
    'computer.screen-click',
    'computer.screen-type',
    'computer.screen-scroll',
    'computer.run',
    'computer.read-file',
    'computer.write-file',
    'computer.export-file',
    'computer.hand-over',
    'computer.cancel-hand-over',
    'computer.take-back',
    'wallet.pay',
    'wallet.cancel',
    'wallet.mark-paid',
    'scripts.run',
    'models.list-for-tasks',
    'tasks.message',
    'tasks.send',
    'tasks.end',
    'kernel.withdraw',
    'texts.send',
    'texts.list',
    'texts.read',
    'texts.forget',
    'texts.arrived',
    'rules.suggest',
    'rules.grant',
    'google.mail-arrived',
    'google.mail-search',
    'google.mail-read',
    'google.mail-read-attachment',
    'google.mail-label',
    'google.mail-draft',
    'google.mail-send',
    'google.mail-reply',
    'google.mail-send-draft',
    'google.calendar-list',
    'google.calendar-list-events',
    'google.calendar-read-event',
    'google.calendar-create-event',
    'google.calendar-change-event',
    'google.calendar-cancel-event',
    'google.calendar-respond',
    'google.drive-search',
    'google.drive-read',
    'google.drive-create',
    'google.drive-change',
    'google.drive-edit-doc',
    'google.drive-read-sheet',
    'google.drive-edit-sheet',
    'google.drive-trash',
    'google.read-status',
    'agent.read-results',
    'devices.rename',
    'recordings.ask',
    'notifications.push',
    'notifications.send',
    'calls.ring',
    'calls.brief',
    'calls.list',
    'calls.goodbye',
    'web.fetch',
    'web.search',
    'mail.read',
    'mail.save-attachment',
    'mail.send',
    'mail.reply',
    'mail.arrived',
    'conversation.create',
    'conversation.post-thread',
    'conversation.history',
    'conversation.change-own-model',
    'files.look',
    'devices.issue-operator-code',
    'devices.sign-out-all',
    'log.export',
    'devices.enrol',
  ]);
});

test('it lets the conversation and a task create and stop a task, and the conversation alone change one', () => {
  const steering = ['tasks.create', 'tasks.stop', 'tasks.change'];
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  expect({
    conversation: steering.filter((name) => capabilities.forKind('conversation').includes(name)),
    tasks: steering.filter((name) => capabilities.forKind('tasks').includes(name)),
  }).toStrictEqual({
    conversation: ['tasks.create', 'tasks.stop', 'tasks.change'],
    tasks: ['tasks.create', 'tasks.stop'],
  });
});

test('it lets you and the host interrupt a turn, and nobody else', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const callers = [
    'you',
    'conversation',
    'tasks',
    'calls',
    'host',
    'sign-in',
    'screen',
    'reader',
    'context',
  ] as const;

  expect(
    callers.filter((caller) => capabilities.forKind(caller).includes('agent.interrupt')),
  ).toStrictEqual(['you', 'host']);
});

test('it never asks before the reads of the turn context, and gives none of them to a thread', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const threads = new Set([
    ...capabilities.forKind('conversation'),
    ...capabilities.forKind('tasks'),
  ]);

  expect({
    context: capabilities.forKind('context'),
    threads: CONTEXT_OPERATIONS.filter((operation) => threads.has(operation)),
  }).toStrictEqual({ context: [...CONTEXT_OPERATIONS], threads: [] });
});

test('it gives the conversation and a task each some rows of the table', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(false);

  expect({
    conversation: capabilities.forKind('conversation').length > 0,
    tasks: capabilities.forKind('tasks').length > 0,
  }).toStrictEqual({ conversation: true, tasks: true });
});

test('it lets the conversation and a task add a package only when a renderer can unpack it', () => {
  const ctx = setupTest();

  const listAdders = (hasRenderer: boolean) =>
    ['conversation', 'tasks', 'calls', 'you'].filter((kind) =>
      ctx.build(false, false, hasRenderer).forKind(kind).includes('screens.add-package'),
    );

  expect({ on: listAdders(true), off: listAdders(false) }).toStrictEqual({
    on: ['conversation', 'tasks', 'calls', 'you'],
    off: ['you'],
  });
});

test('it gives the conversation and a task scripts only when scripts have a place to run', () => {
  const ctx = setupTest();

  const listScripts = (hasScripts: boolean) =>
    ['conversation', 'tasks', 'calls', 'you'].map((kind) =>
      ctx
        .build(false, hasScripts)
        .forKind(kind)
        .filter((name) => name.startsWith('scripts.')),
    );

  const reached = ['scripts.run', 'scripts.result', 'scripts.stop'];
  const yours = ['scripts.result', 'scripts.stop'];

  expect({ on: listScripts(true), off: listScripts(false) }).toStrictEqual({
    on: [reached, reached, reached, yours],
    off: [[], [], [], yours],
  });
});

test('it gives the computer to the conversation and a task only when there is one, and leaves its page to you', () => {
  const ctx = setupTest();

  const listComputer = (hasComputer: boolean) =>
    ['conversation', 'tasks', 'calls', 'you'].map((kind) =>
      ctx
        .build(false, false, true, hasComputer)
        .forKind(kind)
        .filter((name) => name.startsWith('computer.')),
    );

  const shared = [
    'computer.browser-open',
    'computer.browser-navigate',
    'computer.browser-reload',
    'computer.browser-read',
    'computer.browser-screenshot',
    'computer.browser-scroll',
    'computer.browser-click',
    'computer.browser-fill',
    'computer.browser-download',
    'computer.browser-upload',
    'computer.browser-close',
    'computer.screenshot',
    'computer.screen-click',
    'computer.screen-type',
    'computer.screen-scroll',
    'computer.run',
    'computer.read-file',
    'computer.write-file',
    'computer.export-file',
    'computer.hand-over',
    'computer.cancel-hand-over',
    'computer.take-back',
    'computer.read',
  ];

  const always = ['computer.read'];
  const yours = ['computer.watch', 'computer.take-over', 'computer.hand-back', ...always];

  expect({ on: listComputer(true), off: listComputer(false) }).toStrictEqual({
    on: [shared, shared, shared, yours],
    off: [always, always, always, yours],
  });
});
