import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { pickTaskTools } from './pick-task-tools.ts';

function setupTest() {
  const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });

  const plain = {
    description: 'Works the kettle.',
    input: z.strictObject({}),
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Work the kettle', fields: [] }),
    apply: () => done(null),
  };

  return kit.feature({
    operations: {
      'shed.boil': kit.operation(plain),
      'shed.stop-boil': kit.operation({ ...plain, grantedWith: 'shed.boil' }),
    },
  });
}

test('it lists the operations that come with a tool under that tool', () => {
  const shed = setupTest();

  const tools = pickTaskTools({
    grantable: ['shed.boil'],
    usable: ['shed.boil'],
    operations: shed.operations,
    features: [],
  });

  expect(tools).toStrictEqual([
    {
      name: 'shed_boil',
      operation: 'shed.boil',
      covers: ['shed.stop-boil'],
      broughtBy: null,
      canRun: true,
    },
  ]);
});
