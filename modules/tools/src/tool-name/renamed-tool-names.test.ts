import { expect, test } from 'bun:test';
import { findHeldToolName } from './find-held-tool-name';
import { findRenamedToolName, renamedToolNames } from './renamed-tool-names';
import { toSDKToolName } from './to-sdk-tool-name';

test('it renames the 36 tools, each to a name of the form service.action', () => {
  expect(renamedToolNames.size).toBe(36);

  expect([...renamedToolNames.values()]).toSatisfyAll((name: string) =>
    /^[a-z]+\.[a-z_]+$/u.test(name),
  );
});

test('it never renames a tool to a name that another rename replaces', () => {
  const olds = new Set(renamedToolNames.keys());

  expect([...renamedToolNames.values()].filter((name) => olds.has(name))).toStrictEqual([]);
});

test('it gives each renamed tool an SDK name that no other renamed tool has', () => {
  const sdkNames = [...new Set(renamedToolNames.values())].map((name) => toSDKToolName(name));

  expect(new Set(sdkNames).size).toBe(sdkNames.length);
});

test.each([
  ['prompt_write', 'prompt.edit'],
  ['prompt.write', 'prompt.edit'],
  ['mcp__nixie__prompt_write', 'mcp__nixie__prompt_edit'],
  ['tasks.list', 'task.list'],
  ['search', 'web.search'],
  ['listen', 'audio.listen'],
  ['web_fetch', 'web.fetch'],
  ['tasks.list/sandbox', 'task.list/sandbox'],
  ['mcp__nixie__tasks_list', 'mcp__nixie__task_list'],
  ['mcp__nixie__search', 'mcp__nixie__web_search'],
])('it maps the old name %s to %s', (old, current) => {
  expect(findRenamedToolName(old)).toBe(current);
});

test.each([
  'task.list',
  'time.now',
  'mcp__nixie__skill_read',
  'computer.run',
  'mcp__nixie__web_fetch',
])('it finds no rename for %s', (name) => {
  expect(findRenamedToolName(name)).toBeNull();
});

test('it holds the renamed tool when a list names it by its old name or its old SDK name', () => {
  const toolNames = ['task.list', 'web.search', 'time.now'];

  expect([
    findHeldToolName('tasks.list', toolNames),
    findHeldToolName('mcp__nixie__tasks_list', toolNames),
    findHeldToolName('search', toolNames),
    findHeldToolName('mcp__nixie__search', toolNames),
    findHeldToolName('listen', toolNames),
  ]).toStrictEqual(['task.list', 'task.list', 'web.search', 'web.search', null]);
});
