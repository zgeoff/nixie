import { expect, test } from 'bun:test';
import { buildToolChangeNote } from './build-tool-change-note';

test('it builds the inbox note of a tool whose form changed', () => {
  const note = buildToolChangeNote(
    { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new', cause: 'changed' },
    { definitions: { snapshotHash: 'sha256:test' }, thread: 'conversation' },
  );

  expect(note).toStrictEqual({
    kind: 'tool_changed',
    definitions: { snapshotHash: 'sha256:test' },
    thread: 'conversation',
    payload: { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' },
  });
});

test.each(['listed', 'forgotten'] as const)(
  'it builds no note for a pin that moved by %s',
  (cause) => {
    const note = buildToolChangeNote(
      { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new', cause },
      { definitions: { snapshotHash: 'sha256:test' }, thread: 'conversation' },
    );

    expect(note).toBeNull();
  },
);

test('it builds the inbox note of a tool that its server dropped', () => {
  const note = buildToolChangeNote(
    { tool: 'tracker.item_get', fromHash: 'old', toHash: null, cause: 'dropped' },
    { definitions: { snapshotHash: 'sha256:test' }, thread: 'conversation' },
  );

  expect(note).toStrictEqual({
    kind: 'tool_changed',
    definitions: { snapshotHash: 'sha256:test' },
    thread: 'conversation',
    payload: { tool: 'tracker.item_get', fromHash: 'old', toHash: null },
  });
});

test.each(['allowed', 'returned'] as const)(
  'it builds the inbox note of a pin that moved by %s',
  (cause) => {
    const note = buildToolChangeNote(
      { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new', cause },
      { definitions: { snapshotHash: 'sha256:test' }, thread: 'conversation' },
    );

    expect(note).toStrictEqual({
      kind: 'tool_changed',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' },
    });
  },
);
