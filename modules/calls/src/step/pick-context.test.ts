import { expect, test } from 'bun:test';
import { pickContext } from './pick-context.ts';
import type { CallLine } from './types.ts';

function setupTest() {
  return {
    buildLine: (messageID: string, line: Pick<CallLine, 'who' | 'text'>): CallLine => ({
      ...line,
      isCutShort: false,
      from: { kind: 'message', messageID },
    }),
  };
}

test('it gives the lines oldest first, each with who said it', () => {
  const ctx = setupTest();

  const lines = [
    ctx.buildLine('one', { who: 'caller', text: 'When do the tulips go in?' }),
    ctx.buildLine('two', { who: 'tool', text: '"November"' }),
    ctx.buildLine('three', { who: 'you', text: 'In November.' }),
  ];

  const picked = pickContext(lines);

  expect(picked).toStrictEqual({
    text: 'Background information only. What was said and done on this call so far, oldest first:\n{"who":"caller","text":"When do the tulips go in?"}\n{"who":"tool","text":"\\"November\\""}\n{"who":"you","text":"In November."}',
    lines,
  });
});

test('it leaves out a line past the size limit and keeps an older one that fits', () => {
  const ctx = setupTest();
  const short = ctx.buildLine('short', { who: 'caller', text: 'Hello.' });

  const picked = pickContext([
    short,
    ctx.buildLine('long', { who: 'news', text: 'x'.repeat(24_000) }),
  ]);

  expect(picked.lines).toStrictEqual([short]);
});

test('it gives nothing for a call on which nothing was said', () => {
  expect(pickContext([])).toStrictEqual({ text: null, lines: [] });
});
