import { expect, test } from 'bun:test';
import { buildMockTaskStartBounds } from './build-mock-task-start-bounds';

test('it builds bounds with no selectable model, the default limits, a set of memory read and write tools and one conversation tool', () => {
  expect(buildMockTaskStartBounds()).toStrictEqual({
    models: [],
    limits: { default: { turns: 25, dollars: 2 }, max: { turns: 100, dollars: 10 } },
    memoryTools: {
      read: ['memory.recall', 'proposal.list_pending', 'moment.read'],
      write: ['memory.remember', 'memory.edit', 'moment.keep', 'moment.edit'],
    },
    conversationTools: ['skill.read'],
    reportDefaults: { start: 'wake', definition: 'next_turn' },
  });
});

test('it applies overrides on top of the defaults', () => {
  expect(
    buildMockTaskStartBounds({
      models: [
        { name: 'second-look', profile: 'router-b', description: 'Another family', missing: [] },
      ],
    }).models,
  ).toStrictEqual([
    { name: 'second-look', profile: 'router-b', description: 'Another family', missing: [] },
  ]);
});
