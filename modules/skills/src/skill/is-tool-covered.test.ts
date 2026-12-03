import { expect, test } from 'bun:test';
import { isToolCovered } from './is-tool-covered';

test.each([
  ['its nixie name', ['memory.remember'], 'memory.remember', true],
  ['its SDK name', ['mcp__nixie__memory_remember'], 'memory.remember', true],
  ['its name before a rename', ['skill_read'], 'skill.read', true],
  ['the SDK form of its name before a rename', ['mcp__nixie__skill_read'], 'skill.read', true],
  ['another tool', ['memory.edit'], 'memory.remember', false],
  ['a pattern', ['memory.*'], 'memory.remember', false],
])('it covers a tool by %s: %p', (_label, coveredTools, tool, isCovered) => {
  expect(isToolCovered(coveredTools, tool)).toBe(isCovered);
});
