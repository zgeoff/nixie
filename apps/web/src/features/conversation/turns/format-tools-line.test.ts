import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { formatToolsLine } from './format-tools-line.ts';

function setupTest() {
  return {
    read: {
      name: 'web_read',
      outcome: 'done',
      actionID: 'action-1',
      record: buildMockActionRecord({
        summary: { sentence: 'Read the page example.com/seeds', fields: [] },
      }),
    },
    unworded: {
      name: 'garden_soil.test',
      outcome: 'done',
      actionID: 'action-2',
      record: buildMockActionRecord({ summary: null }),
    },
  } as const;
}

test('it says what each tool worked on, then what the turn came to', () => {
  const ctx = setupTest();

  expect(
    formatToolsLine(
      [ctx.read, ctx.unworded],
      buildMockTurn({
        startedAtMs: 1000,
        endedAtMs: 13_300,
        context: { tokens: 41_000, window: 200_000 },
      }),
      ['2 memories'],
    ),
  ).toBe('Read the page example.com/seeds; garden soil test · 2 memories · 41k / 200k · 12.3s');
});

test('it says only what the tools worked on while more of the turn is to come', () => {
  const ctx = setupTest();

  expect(formatToolsLine([ctx.read], null, ['2 memories'])).toBe('Read the page example.com/seeds');
});

test('it says how long a turn with no tools took, in minutes from 60 seconds on', () => {
  expect(formatToolsLine([], buildMockTurn({ startedAtMs: 0, endedAtMs: 65_400 }), [])).toBe(
    '1m 5s',
  );
});

test('it clips long words of a tool', () => {
  const ctx = setupTest();
  const record = buildMockActionRecord({ summary: { sentence: 'a'.repeat(100), fields: [] } });

  expect(formatToolsLine([{ ...ctx.read, record }], null, [])).toBe(`${'a'.repeat(80)}…`);
});
