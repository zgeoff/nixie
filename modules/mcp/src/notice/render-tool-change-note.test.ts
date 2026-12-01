import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderToolChangeNote } from './render-tool-change-note';

test('it renders a tool change with the first 12 hex digits of each hash', () => {
  const record = buildMockLogRecord({
    sequence: 91,
    kind: 'tool_changed',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: {
      tool: 'tracker.item_get',
      fromHash: `sha256:${'a1'.repeat(32)}`,
      toHash: `sha256:${'b2'.repeat(32)}`,
    },
  });

  expect(
    renderToolChangeNote(record, {
      at: 'Tue 3 Mar, 09:12, London',
      ownerName: 'the owner',
      mint: () => 'a1b2c3d4e5f6',
    }),
  ).toBe(
    [
      '<system-message type="mcp" id="a1b2c3d4e5f6" at="Tue 3 Mar, 09:12, London">',
      '[#91] tracker.item_get changed on its server (a1a1a1a1a1a1 to b2b2b2b2b2b2). The tool list holds the new form.',
      '</system-message id="a1b2c3d4e5f6">',
    ].join('\n'),
  );
});

test('it renders a dropped tool as gone', () => {
  const record = buildMockLogRecord({
    sequence: 92,
    kind: 'tool_changed',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: { tool: 'tracker.item_get', fromHash: `sha256:${'a1'.repeat(32)}`, toHash: null },
  });

  expect(
    renderToolChangeNote(record, {
      at: 'Tue 3 Mar, 09:12, London',
      ownerName: 'the owner',
      mint: () => 'a1b2c3d4e5f6',
    }),
  ).toBe(
    [
      '<system-message type="mcp" id="a1b2c3d4e5f6" at="Tue 3 Mar, 09:12, London">',
      '[#92] tracker.item_get is gone (was a1a1a1a1a1a1): its server no longer lists it.',
      '</system-message id="a1b2c3d4e5f6">',
    ].join('\n'),
  );
});

test('it renders a tool that its server lists again as back in the tool list', () => {
  const record = buildMockLogRecord({
    sequence: 93,
    kind: 'tool_changed',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: { tool: 'tracker.item_get', fromHash: null, toHash: `sha256:${'b2'.repeat(32)}` },
  });

  expect(
    renderToolChangeNote(record, {
      at: 'Tue 3 Mar, 09:12, London',
      ownerName: 'the owner',
      mint: () => 'a1b2c3d4e5f6',
    }),
  ).toBe(
    [
      '<system-message type="mcp" id="a1b2c3d4e5f6" at="Tue 3 Mar, 09:12, London">',
      '[#93] tracker.item_get is listed again on its server (b2b2b2b2b2b2). The tool list holds it.',
      '</system-message id="a1b2c3d4e5f6">',
    ].join('\n'),
  );
});

test('it renders a return whose wider form waits as the form the tool list holds and the pending form', () => {
  const record = buildMockLogRecord({
    sequence: 94,
    kind: 'tool_changed',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: {
      tool: 'tracker.item_get',
      fromHash: null,
      toHash: `sha256:${'b2'.repeat(32)}`,
      pendingHash: `sha256:${'c3'.repeat(32)}`,
    },
  });

  expect(
    renderToolChangeNote(record, {
      at: 'Tue 3 Mar, 09:12, London',
      ownerName: 'the owner',
      mint: () => 'a1b2c3d4e5f6',
    }),
  ).toBe(
    [
      '<system-message type="mcp" id="a1b2c3d4e5f6" at="Tue 3 Mar, 09:12, London">',
      '[#94] tracker.item_get is listed again on its server. The tool list holds the form b2b2b2b2b2b2. Its server now lists a wider form (c3c3c3c3c3c3) that waits for your accept.',
      '</system-message id="a1b2c3d4e5f6">',
    ].join('\n'),
  );
});
