import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { pickAssistantTools } from './pick-assistant-tools.ts';

test('it lists what a surface keeps to itself as one tool, and leaves the triggers out', () => {
  const tools = pickAssistantTools({
    column: ['shed.boil', 'shed.read-heat', 'shed.opened', 'shed.sweep', 'kettles'],
    triggers: ['shed.opened'],
    operations: {},
    features: [],
    surfaces: [{ operations: [] }, { operations: ['shed.boil', 'shed.read-heat', 'shed.stop'] }],
  });

  expect(tools).toStrictEqual([
    { operation: 'shed.boil', toolName: 'shed_boil', covers: ['shed.read-heat'] },
    { operation: 'shed.sweep', toolName: 'shed_sweep', covers: [] },
  ]);
});

test.each([
  ['conversation', [{ operation: 'kettles-tin.open', toolName: 'kettles_tin_open', covers: [] }]],
  ['tasks', []],
])(
  'it lists what a feature brings to %s only when that is the conversation',
  (usableBy, listed) => {
    const tin = defineFeature<object>()({ name: 'kettles-tin', subjects: {}, migrations: [] });

    const brought = tin.feature({
      operations: {
        'kettles-tin.open': tin.operation({
          description: 'Opens the tin.',
          input: z.object({}),
          output: z.object({}),
          impact: () => ({
            changesData: false,
            undoable: false,
            destinations: [],
            widensAccess: false,
          }),
          describe: () => ({ sentence: 'Open the tin', fields: [] }),
          apply: () => Promise.resolve(done({})),
        }),
      },
    });

    const kettles = defineFeature<object>()({ name: 'kettles', subjects: {}, migrations: [] });

    const tools = pickAssistantTools({
      column: [],
      triggers: [],
      operations: {},
      features: [
        kettles.feature({ operations: {}, features: () => [brought], usableBy: [usableBy] }),
      ],
      surfaces: [],
    });

    expect(tools).toStrictEqual(listed);
  },
);
