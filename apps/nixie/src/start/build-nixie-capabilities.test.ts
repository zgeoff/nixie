import { expect, test } from 'bun:test';
import { buildNixieCapabilities } from './build-nixie-capabilities.ts';

function setupTest() {
  // The model's tool list follows this order, so a change here reaches every prompt cache.
  const regular = [
    'notebook.write',
    'notebook.edit',
    'notebook.read',
    'notebook.list',
    'notebook.find',
    'notebook.link',
    'notebook.retire',
    'notebook.forget',
    'skills.read',
    'skills.write',
    'skills.edit',
    'skills.retire',
    'time.now',
    'reminders.set',
    'reminders.list',
    'reminders.reschedule',
    'reminders.cancel',
    'memory.remember',
    'memory.edit',
    'memory.recall',
    'memory.retire',
    'memory.restore',
    'memory.pin',
  ];

  const conversationOnly = [
    'tasks.start',
    'tasks.list',
    'tasks.stop',
    'tasks.schedule',
    'tasks.jobs',
    'tasks.unschedule',
    'tasks.message',
  ];

  const code = ['code.run', 'code.send-file'];

  return { regular, conversationOnly, code };
}

test('it gives the conversation and a task their tools in order, the code ones included', () => {
  const ctx = setupTest();
  const capabilities = buildNixieCapabilities({ hasCode: true });

  expect({
    conversation: capabilities.forKind('conversation'),
    tasks: capabilities.forKind('tasks'),
  }).toStrictEqual({
    conversation: [...ctx.regular, ...ctx.code, ...ctx.conversationOnly],
    tasks: [...ctx.regular, ...ctx.code, 'tasks.send'],
  });
});

test('it keeps the code tools from both with no code runner, and leaves them to you', () => {
  const ctx = setupTest();
  const capabilities = buildNixieCapabilities({ hasCode: false });

  expect(capabilities.forKind('conversation')).toStrictEqual([
    ...ctx.regular,
    ...ctx.conversationOnly,
  ]);

  expect(capabilities.forKind('tasks')).toStrictEqual([...ctx.regular, 'tasks.send']);
  expect(capabilities.forKind('you')).toIncludeAllMembers(ctx.code);
});

test('it keeps from you only what a task, the host command and the sign-in do', () => {
  const capabilities = buildNixieCapabilities({ hasCode: true });
  const yours = capabilities.forKind('you');

  expect(capabilities.rows.filter((name) => !yours.includes(name))).toStrictEqual([
    'tasks.send',
    'devices.issue-operator-code',
    'devices.enrol',
    'devices.check',
  ]);
});
