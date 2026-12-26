import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectMarkedValues } from '../authoring/collect-marked-values.ts';
import { KERNEL_OP_SCHEMAS } from './kernel-op-schemas.ts';

test.each(Object.entries(KERNEL_OP_SCHEMAS))(
  'it renders the %s schema as JSON Schema for input and output',
  (_name, schema) => {
    const rendered = [
      z.toJSONSchema(schema, { io: 'input' }),
      z.toJSONSchema(schema, { io: 'output' }),
    ];

    expect(rendered).toSatisfyAll((json: unknown) => typeof json === 'object' && json !== null);
  },
);

test('it refuses an answer with a field it does not know', () => {
  const parsed = KERNEL_OP_SCHEMAS.answer.safeParse({
    questionID: 'q-1',
    choice: 'approve',
    seenDescriptionVersion: null,
    reason: 'extra',
  });

  expect(parsed.success).toBe(false);
});

test('it refuses a note longer than 500 characters', () => {
  const parsed = KERNEL_OP_SCHEMAS.answer.safeParse({
    questionID: 'q-1',
    choice: 'reject',
    seenDescriptionVersion: null,
    note: 'a'.repeat(501),
  });

  expect(parsed.success).toBe(false);
});

test('it refuses an empty question ID', () => {
  const parsed = KERNEL_OP_SCHEMAS.answer.safeParse({
    questionID: '',
    choice: 'approve',
    seenDescriptionVersion: null,
  });

  expect(parsed.success).toBe(false);
});

test.each([0, 201, 1.5])('it refuses an activity limit of %p', (limit) => {
  expect(KERNEL_OP_SCHEMAS.activityRequest.safeParse({ limit }).success).toBe(false);
});

test("it keeps an answer's edits as plain values", () => {
  const answer = {
    questionID: 'q-1',
    choice: 'approve',
    seenDescriptionVersion: 'v-1',
    edits: [{ path: ['text'], value: 'Buy oat milk' }],
  };

  const parsed: unknown = KERNEL_OP_SCHEMAS.answer.parse(answer);

  expect(parsed).toStrictEqual(answer);
});

test('it marks each time in a record of what was done as a time', () => {
  const page = {
    records: [
      {
        id: 'action-1',
        shortID: 'act_7k2m',
        operation: 'garden.dig',
        summary: null,
        actorID: 'user',
        cause: [],
        atMs: 1,
        rulings: [
          {
            check: 'new',
            phase: 'commit',
            ruling: { kind: 'ask', reason: { text: 'It digs.', credits: [] }, expiresAtMs: 3 },
            atMs: 2,
          },
        ],
        reads: [],
        sources: [],
        result: 'asked',
        sends: [],
      },
    ],
    nextAfterSeq: 9,
    nextBeforeSeq: null,
    hasMore: false,
    isStoppedEarly: false,
  };

  const marked = collectMarkedValues(z.toJSONSchema(KERNEL_OP_SCHEMAS.activityPage), page);
  const times = marked.filter((one) => one.mark.kind === 'time').map((one) => one.value);

  expect(times).toIncludeSameMembers([1, 2, 3]);
});

test('it marks when a place first refused a request as a time', () => {
  const status = {
    holds: [],
    failing: [],
    leftOut: [],
    refusedPlaces: [
      { work: 'garden', origin: 'https://seeds.example', reason: 'refused', sinceMs: 4 },
    ],
  };

  const marked = collectMarkedValues(z.toJSONSchema(KERNEL_OP_SCHEMAS.status), status);

  expect(marked).toStrictEqual([
    {
      path: ['refusedPlaces', 0, 'sinceMs'],
      mark: { kind: 'time' },
      value: 4,
      isSure: true,
      isName: false,
    },
  ]);
});
