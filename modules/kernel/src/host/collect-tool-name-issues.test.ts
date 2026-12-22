import { expect, test } from 'bun:test';
import type { NamedOperation } from './collect-tool-name-issues.ts';
import { collectToolNameIssues } from './collect-tool-name-issues.ts';

test.each([
  [
    'distinct names',
    [
      { operation: 'garden.water', toolName: undefined },
      { operation: 'garden.prune', toolName: undefined },
    ],
    [],
  ],
  [
    'an alias that keeps a task tool name apart',
    [
      { operation: 'tasks.send', toolName: 'tasks_message' },
      { operation: 'tasks.create', toolName: undefined },
    ],
    [],
  ],
  [
    'a dot and a hyphen that map to one name',
    [
      { operation: 'garden.water-bed', toolName: undefined },
      { operation: 'garden.water_bed', toolName: undefined },
    ],
    [
      'garden.water-bed and garden.water_bed share the tool name garden_water_bed; give one of them a toolName of its own',
    ],
  ],
  [
    'an alias that takes another operation name',
    [
      { operation: 'tasks.send', toolName: 'tasks_message' },
      { operation: 'tasks.message', toolName: undefined },
    ],
    [
      'tasks.send and tasks.message share the tool name tasks_message; give one of them a toolName of its own',
    ],
  ],
  [
    'an alias a provider refuses',
    [{ operation: 'garden.water', toolName: 'Water Garden' }],
    [
      'the tool name Water Garden of garden.water must be lowercase letters, digits and underscores, starting with a letter, at most 64 long',
    ],
  ],
] satisfies [string, NamedOperation[], string[]][])(
  'it reports %s',
  (_name, operations, issues) => {
    expect(collectToolNameIssues(operations)).toStrictEqual(issues);
  },
);
