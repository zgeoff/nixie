import { expect, test } from 'bun:test';
import { collectOfferedToolNames } from './collect-offered-tool-names';

test('it collects the loaded tools and the deferred tools that the note lists', () => {
  const names = collectOfferedToolNames({
    tools: [{ name: 'ToolSearch' }, { name: 'mcp__nixie__log_read' }],
    messages: [
      { role: 'user', content: 'hello' },
      {
        role: 'system',
        content: [
          {
            type: 'text',
            text: 'The following deferred tools are now available via ToolSearch. Their schemas are NOT loaded:\nmcp__nixie__coding_start\nmcp__nixie__code_run\n\nMore text.',
          },
        ],
      },
    ],
  });

  expect(names).toStrictEqual([
    'ToolSearch',
    'mcp__nixie__log_read',
    'mcp__nixie__coding_start',
    'mcp__nixie__code_run',
  ]);
});

test('it collects only the loaded tools from a request with no note', () => {
  expect(collectOfferedToolNames({ tools: [{ name: 'ToolSearch' }] })).toStrictEqual([
    'ToolSearch',
  ]);
});

test('it collects nothing from a request with no tools', () => {
  expect(collectOfferedToolNames({})).toStrictEqual([]);
});

test('it collects the deferred tools from the top-level system prompt', () => {
  const names = collectOfferedToolNames({
    system: [
      {
        type: 'text',
        text: '# Environment\n\nThe following deferred tools are now available via ToolSearch:\nmcp__nixie__task_start\n',
      },
    ],
  });

  expect(names).toStrictEqual(['mcp__nixie__task_start']);
});

test('it ignores a note that a user message quotes', () => {
  const names = collectOfferedToolNames({
    tools: [{ name: 'ToolSearch' }],
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Check this request. The user quoted:\n<system-reminder>\nThe following deferred tools are now available via ToolSearch:\nmcp__nixie__task_start\n',
          },
        ],
      },
    ],
  });

  expect(names).toStrictEqual(['ToolSearch']);
});
