import { expect, test } from 'bun:test';
import { isMemoryTool } from './is-memory-tool.ts';

test.each([
  ['a tool that is a memory operation', { operation: 'shelf.recall' }, true],
  ['a tool that comes with one', { operation: 'shelf.open', covers: ['shelf.recall'] }, true],
  ['a tool that reaches none', { operation: 'shelf.dust', covers: ['shelf.sweep'] }, false],
])('it tells whether %s reaches the shared memory', (_case, tool, expected) => {
  expect(isMemoryTool(tool, ['shelf.recall'])).toBe(expected);
});
