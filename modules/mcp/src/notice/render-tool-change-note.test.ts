import { expect, test } from 'bun:test';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { renderToolChangeNote } from './render-tool-change-note';

test('it renders a tool change as a system message that names the tool with its old and new hash', () => {
  const record = buildMockLogRecord({
    sequence: 91,
    kind: 'tool_changed',
    thread: 'conversation',
    recordedAt: new Date('2026-03-03T09:12:30Z'),
    payload: { tool: 'tracker.item_get', fromHash: 'aaa111', toHash: 'bbb222' },
  });

  const rendered = renderToolChangeNote(record, {
    at: 'Tue 3 Mar, 09:12, London',
    ownerName: 'the owner',
    mint: () => 'a1b2c3d4e5f6',
  });

  expect(rendered).toBe(
    [
      '<system-message type="mcp" id="a1b2c3d4e5f6" at="Tue 3 Mar, 09:12, London">',
      '[#91] tracker.item_get changed on its server (aaa111 to bbb222). This turn lists the new form.',
      '</system-message id="a1b2c3d4e5f6">',
    ].join('\n'),
  );
});
