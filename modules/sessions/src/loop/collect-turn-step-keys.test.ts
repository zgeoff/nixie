import { expect, test } from 'bun:test';
import type { LogRecord } from '@heynixie/log/records';
import { buildMockLogRecord } from '@heynixie/log/test-utils';
import { collectTurnStepKeys } from './collect-turn-step-keys';

test.each<[string, LogRecord[], string[]]>([
  [
    'a first turn',
    [
      buildMockLogRecord({ sequence: 4, kind: 'task.step_committed', stepKey: 'task:1' }),
      buildMockLogRecord({ sequence: 9, kind: 'task.step_committed', stepKey: 'task:2' }),
    ],
    ['task:1', 'task:2'],
  ],
  [
    'a turn after one whose closing commit follows its end',
    [
      buildMockLogRecord({ sequence: 4, kind: 'task.step_committed', stepKey: 'task:1' }),
      buildMockLogRecord({ sequence: 8, kind: 'model.turn_ended' }),
      buildMockLogRecord({ sequence: 9, kind: 'task.step_committed', stepKey: 'task:2' }),
      buildMockLogRecord({ sequence: 14, kind: 'task.step_committed', stepKey: 'task:3' }),
    ],
    ['task:3'],
  ],
  [
    'a new turn whose first step has not committed',
    [
      buildMockLogRecord({ sequence: 8, kind: 'model.turn_ended' }),
      buildMockLogRecord({ sequence: 9, kind: 'task.step_committed', stepKey: 'task:2' }),
    ],
    [],
  ],
])('it collects the step keys of the open turn for %s', (_title, records, expected) => {
  expect(collectTurnStepKeys(records)).toStrictEqual(expected);
});
