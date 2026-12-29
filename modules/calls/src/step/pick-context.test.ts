import { expect, test } from 'bun:test';
import { pickContext } from './pick-context.ts';
import type { CallLine } from './types.ts';

function setupTest() {
  return {
    buildLine: (line: Pick<CallLine, 'who' | 'text'>): CallLine => ({
      ...line,
      isCutShort: false,
    }),
  };
}

test('it gives the lines oldest first, each with who said it', () => {
  const ctx = setupTest();

  const lines = [
    ctx.buildLine({ who: 'caller', text: 'When do the tulips go in?' }),
    ctx.buildLine({ who: 'tool', text: '"November"' }),
    ctx.buildLine({ who: 'you', text: 'In November.' }),
  ];

  const picked = pickContext(lines, [], 'Robin');

  expect(picked).toStrictEqual({
    text: 'Background information only. What was said and done on this call so far, oldest first:\n{"who":"caller","text":"When do the tulips go in?"}\n{"who":"tool","text":"\\"November\\""}\n{"who":"you","text":"In November."}',
    lines,
  });
});

test('it leaves out a line past the size limit and keeps an older one that fits', () => {
  const ctx = setupTest();
  const short = ctx.buildLine({ who: 'caller', text: 'Hello.' });

  const picked = pickContext(
    [short, ctx.buildLine({ who: 'news', text: 'x'.repeat(24_000) })],
    [],
    'Robin',
  );

  expect(picked.lines).toStrictEqual([short]);
});

test('it gives nothing for a call on which nothing was said', () => {
  expect(pickContext([], [], 'Robin')).toStrictEqual({ text: null, lines: [] });
});

test('it gives the latest 40 chat messages within the size limit, oldest first', () => {
  const chat = Array.from({ length: 41 }, (_, index) => ({
    who: 'user' as const,
    text: index === 40 ? 'x'.repeat(24_000) : `Seed packet ${String(index)}`,
  }));

  const picked = pickContext([], chat, 'Robin');

  expect(picked).toStrictEqual({
    text: [
      'Background information only. The latest of your chat with Robin, oldest first:',
      ...Array.from({ length: 39 }, (_, index) =>
        JSON.stringify({ who: 'user', text: `Seed packet ${String(index + 1)}` }),
      ),
    ].join('\n'),
    lines: [],
  });
});
