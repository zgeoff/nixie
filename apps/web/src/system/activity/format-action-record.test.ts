import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../test-utils/build-mock-action-record.ts';
import { formatActionRecord } from './format-action-record.ts';

test('it shows what an action did by its summary, when it has one', () => {
  const record = buildMockActionRecord({
    summary: { sentence: 'Water the beans', fields: [] },
  });

  expect(formatActionRecord(record, 'actor-owner', new Map()).what).toBe('Water the beans → done');
});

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

test('it says which earlier question a rejection came from, and that this call asked nothing', () => {
  const record = buildMockActionRecord({
    result: 'rejected',
    earlierShortID: 'qst_7k2m',
    rulings: [
      {
        check: 'new',
        phase: 'before-prepare',
        atMs: 1_800_000_000_000,
        ruling: { kind: 'ask', reason: { text: 'watering the lawn asks first', credits: [] } },
      },
    ],
  });

  expect(
    formatActionRecord(record, 'actor-owner', new Map([['actor-assistant', 'nixie']])),
  ).toStrictEqual({
    who: 'nixie',
    what: 'garden.water → rejected, as you declined this same action earlier in this run (qst_7k2m)',
    rulings: [{ verdict: 'would ask you', text: 'watering the lawn asks first', credits: [] }],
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

test('it reads a send that was too late to start as not sent', () => {
  const record = buildMockActionRecord({
    result: 'sent',
    sends: [{ sendID: 'send-1', outcome: 'failed', tooLate: true, sources: [] }],
  });

  expect(formatActionRecord(record, 'actor-owner', new Map()).what).toBe(
    'garden.water → not sent, as the time for it had passed',
  );
});

test.each(['abandoned', 'failed'] as const)(
  'it reads a send that ended %s and may have gone as maybe sent',
  (outcome) => {
    const record = buildMockActionRecord({
      result: 'sent',
      sends: [{ sendID: 'send-1', outcome, mayHaveGone: true, sources: [] }],
    });

    expect(formatActionRecord(record, 'actor-owner', new Map()).what).toBe(
      'garden.water → may have been sent, and no more tries',
    );
  },
);

test('it marks an action whose sources nixie could not trace', () => {
  const record = buildMockActionRecord({ sources: 'untraced' });

  expect(formatActionRecord(record, 'actor-owner', new Map()).marks).toStrictEqual([
    'sources untraced',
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
