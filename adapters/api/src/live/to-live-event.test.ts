import { expect, test } from 'bun:test';
import { toLiveEvent } from './to-live-event.ts';

test('it drops an update of another thread, such as a task', () => {
  const event = toLiveEvent(
    { kind: 'turn-started', threadID: 'task-9', turnID: 't-1' },
    'conversation',
  );

  expect(event).toBeNull();
});

test.each([
  [
    { kind: 'text-delta', threadID: 'conversation', turnID: 't-1', text: 'Hi' },
    { kind: 'delta', turnID: 't-1', text: 'Hi' },
  ],
  [
    {
      kind: 'call-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notes_write',
      outcome: 'held',
    },
    { kind: 'call-ended', turnID: 't-1', name: 'notes_write', outcome: 'held' },
  ],
  [
    {
      kind: 'call-ended',
      threadID: 'conversation',
      turnID: 't-1',
      name: 'notes_write',
      outcome: 'gated',
    },
    { kind: 'call-ended', turnID: 't-1', name: 'notes_write', outcome: 'gated' },
  ],
  [
    { kind: 'turn-ended', threadID: 'conversation', turnID: 't-1', outcome: 'interrupted' },
    { kind: 'turn-ended', turnID: 't-1', outcome: 'interrupted' },
  ],
] as const)('it carries %p to the client as %p', (update, event) => {
  expect(toLiveEvent(update, 'conversation')).toStrictEqual(event);
});
