import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { z } from 'zod';
import { pickRunningInput } from './pick-running-input.ts';

// A shed whose lock takes a code, and whose two ways to label a pot share a tool name.
function setupTest() {
  const door = z.string();
  const lock = z.strictObject({ door, code: z.string() });
  const kit = defineFeature()({ name: 'shed', subjects: {}, migrations: [] });

  const parts = {
    description: 'Changes the shed.',
    output: z.null(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Change the shed', fields: [] }),
    apply: () => done(null),
  };

  const pot = z.string();
  const label = z.strictObject({ pot, pin: z.string() });

  return [
    kit.feature({
      operations: {
        'shed.set-lock': kit.operation({
          ...parts,
          input: lock,
          secret: { input: ['code'] },
        }),
        'shed.label': kit.operation({ ...parts, input: label }),
        'shed.label-own': kit.operation({
          ...parts,
          toolName: 'shed_label',
          input: label,
          secret: { input: ['pin'] },
        }),
      },
    }),
  ];
}

test.each([
  [
    'leaves out a secret when the model used the operation name',
    'shed.set-lock',
    '{"door":"north","code":"4412"}',
    '{"door":"north"}',
  ],
  [
    'leaves out a field that the operation keeps secret',
    'shed_set_lock',
    '{"door":"north","code":"4412"}',
    '{"door":"north"}',
  ],
  [
    'leaves out what any operation of a shared tool name keeps secret',
    'shed_label',
    '{"pot":"fern","pin":"4412"}',
    '{"pot":"fern"}',
  ],
  [
    'gives the whole input of a tool that no operation has',
    'greenhouse_open',
    '{"code":"4412"}',
    '{"code":"4412"}',
  ],
  [
    'gives nothing of a secret input when the scrub of known secrets renamed a field',
    'shed_set_lock',
    '{"door":"north","[secret removed]":"4412"}',
    null,
  ],
  ['gives nothing of a secret input that is no JSON', 'shed_set_lock', '{"code":"44', null],
  ['gives nothing of a secret input that has no fields', 'shed_set_lock', '"4412"', null],
])('it %s', (_title, toolName, input, picked) => {
  const features = setupTest();

  expect(pickRunningInput(features, toolName, input)).toBe(picked);
});
