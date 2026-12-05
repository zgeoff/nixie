import { expect, onTestFinished, test } from 'bun:test';
import { inboxKinds } from './inbox-kinds';
import { isInboxKind } from './is-inbox-kind';

test.each([
  ['owner_message', true],
  ['proposals.settled', true],
  ['trigger.task_input', true],
  ['tool_called', false],
  ['task.step_committed', false],
  ['mail.arrived', false],
])('it counts a %s record as one that can be in the inbox: %p', (kind, expected) => {
  inboxKinds.set([]);

  expect(isInboxKind(kind)).toStrictEqual(expected);
});

test('it counts a kind that a feature adds to the inbox as one that can be in it', () => {
  inboxKinds.set([
    { kind: 'mail.arrived', isInbox: () => false, wakes: () => true, render: () => 'mail' },
  ]);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  expect(isInboxKind('mail.arrived')).toStrictEqual(true);
});
