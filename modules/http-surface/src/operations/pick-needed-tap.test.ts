import { expect, test } from 'bun:test';
import { pickNeededTap } from './pick-needed-tap.ts';

test.each([
  {
    title: 'an act refused for a tap',
    operation: 'rules.change',
    result: {
      kind: 'denied',
      actionID: 'a-1',
      reason: { text: 'it needs a tap', credits: [], detail: { level: 'recent' } },
      canRetry: true,
    },
    level: 'recent',
  },
  {
    title: 'an answer whose action was refused for a tap',
    operation: 'kernel.answer',
    result: {
      kind: 'done',
      actionID: 'a-1',
      value: {
        kind: 'not-run',
        result: {
          kind: 'denied',
          reason: { text: 'it needs a tap', credits: [], detail: { level: 'every-time' } },
          canRetry: true,
        },
      },
    },
    level: 'every-time',
  },
  {
    title: 'an act refused by a rule',
    operation: 'rules.change',
    result: {
      kind: 'denied',
      actionID: 'a-1',
      reason: { text: 'a rule refuses it', credits: [], detail: { level: 'recent' } },
    },
    level: null,
  },
  {
    title: 'an act that can be lifted by something else',
    operation: 'rules.change',
    result: {
      kind: 'denied',
      actionID: 'a-1',
      reason: { text: 'come back later', credits: [] },
      canRetry: true,
    },
    level: null,
  },
  {
    title: 'an act that was done',
    operation: 'rules.change',
    result: { kind: 'done', actionID: 'a-1', value: {} },
    level: null,
  },
] as const)('it answers $level for $title', (row) => {
  expect(pickNeededTap(row.operation, row.result)).toBe(row.level);
});
