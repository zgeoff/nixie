import { expect, test } from 'bun:test';
import type { KeyedResult } from '@heynixie/tools/run';
import { isWholeResultStored } from './is-whole-result-stored';

type Settled = KeyedResult['settled'];

test.each<[string, Settled, boolean]>([
  [
    'a typed result that the record holds',
    {
      outcome: 'result',
      actionID: null,
      sources: {},
      reply: { kind: 'typed', result: { rows: ['a', 'b'] }, images: [] },
      content: { result: { rows: ['a', 'b'] } },
    },
    true,
  ],
  [
    'a typed result that a metadata record replaced',
    {
      outcome: 'result',
      actionID: null,
      sources: {},
      reply: { kind: 'typed', result: { rows: ['a', 'b'] }, images: [] },
      content: { result: { count: 2 } },
    },
    false,
  ],
  [
    'a text reply that the record holds',
    {
      outcome: 'error',
      actionID: null,
      sources: {},
      content: { message: 'no such note' },
      reply: { kind: 'text', text: 'no such note', isError: true },
    },
    true,
  ],
  [
    'a text reply that a record of metadata alone replaced',
    {
      outcome: 'error',
      actionID: null,
      sources: {},
      content: { count: 1 },
      reply: { kind: 'text', text: 'no such note', isError: true },
    },
    false,
  ],
  [
    'a text reply with a policy notice that the host adds and the record leaves out',
    {
      outcome: 'error',
      actionID: null,
      sources: {},
      content: { message: 'no such note' },
      conditionNotice: 'A condition of the policy failed.',
      reply: { kind: 'text', text: 'no such note', isError: true },
    },
    true,
  ],
])('#isWholeResultStored gives the answer for %s', (_title, settled, expected) => {
  expect(isWholeResultStored(settled)).toBe(expected);
});
