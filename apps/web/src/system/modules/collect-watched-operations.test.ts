import { expect, test } from 'bun:test';
import { collectWatchedOperations } from './collect-watched-operations.ts';

test('it collects the operations whose watch prefix the event kind starts with', () => {
  expect(
    collectWatchedOperations(
      [
        { eventKindPrefix: 'kernel.question-', operations: ['kernel.questions'] },
        { eventKindPrefix: 'kernel.actor-', operations: ['kernel.actors'] },
      ],
      'kernel.question-raised',
    ),
  ).toStrictEqual(['kernel.questions']);
});

test('it collects every watched operation once for a read of everything', () => {
  expect(
    collectWatchedOperations(
      [
        { eventKindPrefix: 'kernel.question-', operations: ['kernel.questions'] },
        { eventKindPrefix: '', operations: ['kernel.activity', 'kernel.questions'] },
      ],
      null,
    ),
  ).toStrictEqual(['kernel.questions', 'kernel.activity']);
});

test('it refreshes only the affected feature and readers that follow every erasure', () => {
  expect(
    collectWatchedOperations(
      [
        {
          eventKindPrefix: 'events.erased',
          subjectPrefixes: ['files.'],
          operations: ['files.list'],
        },
        {
          eventKindPrefix: 'events.erased',
          subjectPrefixes: ['conversation.', 'threads.'],
          operations: ['conversation.list'],
        },
        { eventKindPrefix: 'events.erased', operations: ['spending.read'] },
      ],
      'events.erased',
      'threads.message',
    ),
  ).toStrictEqual(['conversation.list', 'spending.read']);
});

test('it collects nothing for an event no watch covers', () => {
  expect(
    collectWatchedOperations(
      [{ eventKindPrefix: 'kernel.actor-', operations: ['kernel.actors'] }],
      'kernel.action-settled',
    ),
  ).toStrictEqual([]);
});
