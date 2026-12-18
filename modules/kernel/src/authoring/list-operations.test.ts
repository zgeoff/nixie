import { expect, test } from 'bun:test';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { done } from './done.ts';
import { listOperations } from './list-operations.ts';

function setupTest() {
  const garden = defineFeature<object>()({ name: 'garden', subjects: {}, migrations: [] });
  const tools = defineFeature<object>()({ name: 'tools', subjects: {}, migrations: [] });

  const shared = {
    description: 'Does one thing in the garden.',
    input: z.object({ note: z.string() }),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Do one thing.', fields: [] }),
    apply: () => Promise.resolve(done(null)),
  };

  return {
    feature: garden.feature({
      operations: {
        'garden.water': garden.operation({
          ...shared,
          effects: ['garden.water', 'garden.soak'],
          content: ['note'],
        }),
      },
    }),
    service: {
      key: 'tools',
      owner: tools.feature({ operations: { 'tools.lend': tools.operation(shared) } }),
      start: () => ({}),
    },
  };
}

test("it lists a feature's operations, a service's and the kernel's, each with its effects and free text", () => {
  const ctx = setupTest();
  const listed = listOperations([ctx.feature], [ctx.service]);

  expect(listed).toIncludeAllMembers([
    { name: 'garden.water', effects: ['garden.water', 'garden.soak'], content: ['note'] },
    { name: 'tools.lend', effects: ['tools.lend'], content: null },
    { name: 'kernel.answer', effects: ['kernel.answer'], content: ['edits', 'note'] },
    { name: 'kernel.pause', effects: ['kernel.pause'], content: null },
  ]);
});
