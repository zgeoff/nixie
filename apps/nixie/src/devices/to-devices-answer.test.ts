import { expect, test } from 'bun:test';
import type { ActionID, ActionResult } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { toDevicesAnswer } from './to-devices-answer.ts';
import type { DevicesAnswer } from './to-devices-answer.ts';

interface Row {
  readonly title: string;
  readonly result: ActionResult<null, { readonly kind: 'not-found' | 'needed' }>;
  readonly answer: DevicesAnswer<null>;
}

test.each<Row>([
  {
    title: 'the value of an action that ran',
    result: { kind: 'done', actionID: toTagged<ActionID>('action-1'), value: null },
    answer: { kind: 'done', value: null },
  },
  {
    title: 'the sentence of a refusal',
    result: {
      kind: 'refused',
      actionID: toTagged<ActionID>('action-1'),
      refusal: { kind: 'needed' },
      sentence: 'Only this passkey opens 2 locked secrets.',
    },
    answer: {
      kind: 'refused',
      reason: 'needed',
      detail: 'Only this passkey opens 2 locked secrets.',
    },
  },
  {
    title: 'each issue of an input that is not valid',
    result: {
      kind: 'invalid',
      issues: [
        { path: ['sessionID'], message: 'set sessionID' },
        { path: ['deviceName'], message: 'set deviceName' },
      ],
    },
    answer: { kind: 'refused', reason: 'invalid', detail: 'set sessionID; set deviceName' },
  },
  {
    title: 'the reason of a denial',
    result: {
      kind: 'denied',
      actionID: toTagged<ActionID>('action-1'),
      reason: { text: 'your rule says no', credits: [] },
    },
    answer: { kind: 'refused', reason: 'denied', detail: 'your rule says no' },
  },
  {
    title: 'the reason of a failure',
    result: {
      kind: 'failed',
      actionID: toTagged<ActionID>('action-1'),
      reason: 'the store is full',
    },
    answer: { kind: 'refused', reason: 'failed', detail: 'the store is full' },
  },
  {
    title: 'that nixie stopped',
    result: { kind: 'stopped', hasBegun: false },
    answer: {
      kind: 'refused',
      reason: 'failed',
      detail: 'nixie stopped before it answered. Look at the list before you try again',
    },
  },
])('it answers with $title', (row) => {
  expect(toDevicesAnswer(row.result)).toStrictEqual(row.answer);
});
