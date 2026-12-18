import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';

test('it shows who ran an action, its operation and how it ended', () => {
  expect(
    formatActionRecord(
      buildMockActionRecord(),
      'actor-owner',
      new Map([['actor-assistant', 'nixie']]),
    ),
  ).toStrictEqual({ who: 'nixie', what: 'garden.water → done', rulings: [], marks: [] });
});

test('it shows each ruling with the items it credits', () => {
  const record = buildMockActionRecord({
    actorID: 'actor-owner',
    result: 'denied',
    rulings: [
      {
        check: 'new',
        phase: 'before-prepare',
        atMs: 1_800_000_000_000,
        ruling: {
          kind: 'deny',
          reason: {
            text: 'no watering after dark',
            credits: [{ item: { type: 'rules.rule', id: 'rule-1' }, version: 2 }],
          },
        },
      },
    ],
  });

  expect(formatActionRecord(record, 'actor-owner', new Map())).toStrictEqual({
    who: 'You',
    what: 'garden.water → denied',
    rulings: [
      {
        verdict: 'denied',
        text: 'no watering after dark',
        credits: [{ type: 'rules.rule', id: 'rule-1' }],
      },
    ],
    marks: [],
  });
});

test.each([
  [['done'], 'sent'],
  [['done', 'unknown'], 'unknown whether it went through'],
  [['pending'], 'sending'],
  [['failed'], 'send failed'],
  [['abandoned'], 'not sent, and no more tries'],
] as const)('it reads sends that ended %p as %p', (outcomes, expected) => {
  const record = buildMockActionRecord({
    result: 'sent',
    sends: outcomes.map((outcome, index) => ({ sendID: `send-${index}`, outcome, sources: [] })),
  });

  expect(formatActionRecord(record, 'actor-owner', new Map()).what).toBe(
    `garden.water → ${expected}`,
  );
});

test('it marks an action from a script whose sources nixie could not trace', () => {
  const record = buildMockActionRecord({
    sources: 'untraced',
    journal: { toolUseID: 'tool-1', operation: 'garden.water', count: 1 },
  });

  expect(formatActionRecord(record, 'actor-owner', new Map()).marks).toStrictEqual([
    'sources untraced',
    'from a script',
  ]);
});

test('it shows a ruling once when a later check rules the same way, and again when one differs', () => {
  const record = buildMockActionRecord({
    rulings: [
      {
        check: 'new',
        phase: 'before-prepare',
        atMs: 1_800_000_000_000,
        ruling: { kind: 'ask', reason: { text: 'watering the lawn asks first', credits: [] } },
      },
      {
        check: 'new',
        phase: 'commit',
        atMs: 1_800_000_000_000,
        ruling: { kind: 'ask', reason: { text: 'watering the lawn asks first', credits: [] } },
      },
      {
        check: 'new',
        phase: 'commit',
        atMs: 1_800_000_000_000,
        ruling: { kind: 'allow', reason: { text: 'you approved it', credits: [] } },
      },
    ],
  });

  expect(formatActionRecord(record, 'actor-owner', new Map()).rulings).toStrictEqual([
    { verdict: 'asked you', text: 'watering the lawn asks first', credits: [] },
    { verdict: 'allowed', text: 'you approved it', credits: [] },
  ]);
});

test('it says what the action did in the words its feature kept', () => {
  const record = buildMockActionRecord({
    account: { sentence: 'Water the beans', fields: [] },
  });

  expect(formatActionRecord(record, 'actor-you', new Map()).what).toBe('Water the beans → done');
});
