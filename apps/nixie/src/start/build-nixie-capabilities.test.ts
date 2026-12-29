import { expect, test } from 'bun:test';
import { createFakeCodeRuntime, runFakeLines } from '@heynixie/code/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildListedNixie } from './build-listed-nixie.ts';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';
import { CONTEXT_OPERATIONS } from './constants.ts';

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
    startHost: (withCodeRunner: boolean) => {
      const fake = createFakeCodeRuntime(runFakeLines);

      const options = withCodeRunner
        ? { codeRunner: { runtime: fake.runtime, image: 'code-test' } }
        : {};

      return startAssistantTestHost([{ text: 'Noted.' }], options);
    },
  };
}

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

test('it gives a call its ordinary tools and the protected thread operations', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true, true, true, true);

  expect(capabilities.forKind('calls')).toStrictEqual([
    'notebook.read',
    'notebook.find',
    'notebook.write',
    'notebook.edit',
    'skills.read',
    'time.now',
    'reminders.set',
    'reminders.list',
    'reminders.edit',
    'reminders.skip',
    'reminders.snooze',
    'reminders.cancel',
    'memory.remember',
    'memory.edit',
    'memory.recall',
    'models.list',
    'kernel.list-proposals',
    'threads.read',
    'agents.list',
    'agents.create',
    'agents.clone',
    'agents.edit',
    'agents.retire',
    'kernel.withdraw',
    'google.calendar-list',
    'google.calendar-list-events',
    'google.calendar-read-event',
    'models.read-copy',
    'models.inspect-reply-reference',
    'models.inspect-request-reference',
    'notifications.send',
    'calls.list',
    'calls.goodbye',
    'web.fetch',
    'web.search',
    'conversation.create',
    'conversation.post-thread',
    'conversation.list',
    'conversation.find',
    'conversation.history',
    'conversation.change-own-model',
    'conversation.add-agent-to-thread',
    'conversation.remove-agent-from-thread',
    'conversation.read-wake-limit',
    'conversation.set-wake-limit',
    'conversation.schedule',
    'conversation.list-schedules',
    'conversation.edit-schedule',
    'conversation.cancel-schedule',
    'instructions.render-reference',
  ]);
});

test('it keeps code runs from the conversation with no code runner, and still lets it send you a file', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(false);

  expect({
    conversation: capabilities.forKind('conversation').filter((name) => name.startsWith('code.')),
    you: capabilities.forKind('you').filter((name) => name.startsWith('code.')),
  }).toStrictEqual({
    conversation: ['code.send-file'],
    you: ['code.run', 'code.send-file', 'code.forget', 'code.read-sent'],
  });
});

test('it keeps the internal operations outside the signed-in client capability', () => {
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
    'kernel.withdraw',
    'texts.send',
    'texts.list',
    'texts.read',
    'texts.forget',
    'texts.arrived',
    'rules.suggest',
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
    'models.inspect-reply-reference',
    'models.inspect-request-reference',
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
    'conversation.add-agent-to-thread',
    'conversation.remove-agent-from-thread',
    'instructions.render-reference',
    'files.look',
    'devices.issue-operator-code',
    'devices.sign-out-all',
    'log.export',
    'devices.enrol',
  ]);
});

test('it gives the user the operation that interrupts a turn', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const callers = [
    'you',
    'conversation',
    'calls',
    'host',
    'sign-in',
    'screen',
    'reader',
    'context',
  ] as const;

  expect(
    callers.filter((caller) => capabilities.forKind(caller).includes('agent.interrupt')),
  ).toStrictEqual(['you']);
});

test('it keeps naming a place from the assistant, which may mark one and lift a block', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const assistant = new Set(capabilities.forKind('conversation'));

  expect({
    assistant: ['places.lift-block', 'places.mark', 'places.rename'].filter((name) =>
      assistant.has(name),
    ),
    host: capabilities.forKind('host').filter((name) => name.startsWith('places.')),
  }).toStrictEqual({
    assistant: ['places.lift-block', 'places.mark'],
    host: ['places.list', 'places.remove', 'places.mark'],
  });
});

test('it keeps forgetting, the notices and their undo from the assistant, and gives each read of the turn context only to it', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const assistant = new Set(capabilities.forKind('conversation'));

  expect({
    assistant: ['memory.forget', 'memory.notices', 'memory.undo', 'memory.context'].filter((name) =>
      assistant.has(name),
    ),
    context: capabilities.forKind('context'),
  }).toStrictEqual({
    assistant: [],
    context: ['memory.context', 'google.read-status', 'models.context'],
  });
});

test('it never asks before the reads of the turn context, and gives none of them to a thread', () => {
  const ctx = setupTest();
  const capabilities = ctx.build(true);

  const threads = new Set(capabilities.forKind('conversation'));

  expect({
    context: capabilities.forKind('context'),
    threads: CONTEXT_OPERATIONS.filter((operation) => threads.has(operation)),
  }).toStrictEqual({ context: [...CONTEXT_OPERATIONS], threads: [] });
});

test('it lets the conversation add a package only when a renderer can unpack it', () => {
  const ctx = setupTest();

  const listAdders = (hasRenderer: boolean) =>
    ['conversation', 'you'].filter((kind) =>
      ctx.build(false, false, hasRenderer).forKind(kind).includes('screens.add-package'),
    );

  expect({ on: listAdders(true), off: listAdders(false) }).toStrictEqual({
    on: ['conversation', 'you'],
    off: ['you'],
  });
});

test('it gives the conversation scripts only when scripts have a place to run', () => {
  const ctx = setupTest();

  const listScripts = (hasScripts: boolean) =>
    ['conversation', 'you'].map((kind) =>
      ctx
        .build(false, hasScripts)
        .forKind(kind)
        .filter((name) => name.startsWith('scripts.')),
    );

  const reached = ['scripts.run', 'scripts.result', 'scripts.stop'];
  const yours = ['scripts.result', 'scripts.stop'];

  expect({ on: listScripts(true), off: listScripts(false) }).toStrictEqual({
    on: [reached, yours],
    off: [[], yours],
  });
});

test('it gives no caller a task operation or a task-specific model setting', () => {
  const capabilities = setupTest().build(true, true, true, true);

  const retired = capabilities.rows.filter(
    (operation) => operation.startsWith('tasks.') || operation === 'models.list-for-tasks',
  );

  expect(retired).toStrictEqual([]);
  expect(capabilities.callers).not.toContain('tasks');
});

test('it gives the computer to the conversation only when there is one, and leaves its page to you', () => {
  const ctx = setupTest();

  const listComputer = (hasComputer: boolean) =>
    ['conversation', 'you'].map((kind) =>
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
    on: [shared, yours],
    off: [[], yours],
  });
});
