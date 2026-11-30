import { expect, test } from 'bun:test';
import { mcpInboxKinds } from './mcp-inbox-kinds';

test('it adds the changed tool as an inbox kind that wakes no task', () => {
  expect(
    mcpInboxKinds.map((entry) => ({ kind: entry.kind, wakes: entry.wakes({}) })),
  ).toStrictEqual([{ kind: 'tool_changed', wakes: false }]);
});
