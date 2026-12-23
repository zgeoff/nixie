import { expect, test } from 'bun:test';
import { collectActionText } from './collect-action-text.ts';

test.each([
  [
    'the string values of a done value, and no key, kind or action ID',
    { result: { kind: 'done', actionID: 'a-1', value: { title: 'Dune', tags: ['sand', 3] } } },
    ['Dune', 'sand'],
  ],
  [
    'a refusal and its sentence',
    { result: { kind: 'refused', actionID: 'a-1', refusal: { code: 'lent' }, sentence: 'Out.' } },
    ['lent', 'Out.'],
  ],
  [
    "a failed action's reason",
    { result: { kind: 'failed', actionID: 'a-1', reason: 'the shelf fell' } },
    ['the shelf fell'],
  ],
  [
    "a send's outcome",
    {
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'done', sent: { to: 'Sam' }, confirmedBy: 'mail' },
      },
    },
    ['Sam'],
  ],
  [
    "a failed send's reason",
    {
      result: {
        kind: 'sent',
        actionID: 'a-1',
        outcome: { kind: 'failed', reason: 'bounced' },
      },
    },
    ['bounced'],
  ],
  [
    'nothing from a denial',
    {
      result: {
        kind: 'denied',
        actionID: 'a-1',
        reason: { text: 'not allowed', credits: [] },
      },
    },
    [],
  ],
  ['nothing from a kind-only result', { kept: 'kind' }, []],
  ['nothing from a routine read', { routine: true }, []],
  [
    'nothing from a result that is damaged',
    { result: { kind: 'failed', actionID: 'a-1', reason: 42 } },
    [],
  ],
])('#collectActionText collects %s', (_name, payload, expected) => {
  expect(
    collectActionText({
      settled: { kind: 'present', payload },
      described: null,
      isSummaryPrivate: false,
      mayBePrivate: false,
      isAsker: false,
    }),
  ).toStrictEqual(expected);
});

test('#collectActionText collects the sentence and field values of the summary, before the result', () => {
  expect(
    collectActionText({
      settled: {
        kind: 'present',
        payload: { result: { kind: 'done', actionID: 'a-1', value: 'lent' } },
      },
      described: {
        kind: 'present',
        payload: { sentence: 'Lend Dune.', fields: [{ label: 'Reader', value: 'Sam' }] },
      },
      isSummaryPrivate: false,
      mayBePrivate: false,
      isAsker: false,
    }),
  ).toStrictEqual(['Lend Dune.', 'Sam', 'lent']);
});

test.each([
  ['an erased result', { kind: 'erased', erasedAtMs: 4, why: 'forget' }],
  ['a result the log no longer holds', null],
] as const)('#collectActionText collects nothing from %s', (_name, settled) => {
  expect(
    collectActionText({
      settled,
      described: null,
      isSummaryPrivate: false,
      mayBePrivate: false,
      isAsker: false,
    }),
  ).toStrictEqual([]);
});

test.each([
  ['the actor who asked', true, ['Lend diary.', 'diary']],
  ['another actor', false, []],
])('#collectActionText collects a private action for %s', (_name, isAsker, expected) => {
  expect(
    collectActionText({
      settled: {
        kind: 'present',
        payload: { result: { kind: 'done', actionID: 'a-1', value: 'diary', isPrivate: true } },
      },
      described: { kind: 'present', payload: { sentence: 'Lend diary.', fields: [] } },
      isSummaryPrivate: true,
      mayBePrivate: true,
      isAsker,
    }),
  ).toStrictEqual(expected);
});

test.each([
  ['the actor who asked', true, ['the ledger is locked']],
  ['another actor', false, []],
])(
  '#collectActionText collects the failure of an operation that may be private, with no summary, for %s',
  (_name, isAsker, expected) => {
    expect(
      collectActionText({
        settled: {
          kind: 'present',
          payload: { result: { kind: 'failed', actionID: 'a-1', reason: 'the ledger is locked' } },
        },
        described: null,
        isSummaryPrivate: false,
        mayBePrivate: true,
        isAsker,
      }),
    ).toStrictEqual(expected);
  },
);
