import { expect, test } from 'bun:test';
import type { CallLine } from '../step/types.ts';
import { collectTranscript } from './collect-transcript.ts';

function setupTest() {
  return {
    buildLine: (messageID: string, line: Pick<CallLine, 'who' | 'text'>): CallLine => ({
      ...line,
      isCutShort: false,
      from: { kind: 'message', messageID },
    }),
  };
}

test('it keeps the last 32,000 characters, oldest line first', () => {
  const ctx = setupTest();
  const second = ctx.buildLine('second', { who: 'you', text: `${'a'.repeat(32_000)}end` });
  const third = ctx.buildLine('third', { who: 'caller', text: 'Bye.' });

  const transcript = collectTranscript([
    ctx.buildLine('first', { who: 'caller', text: 'far too old' }),
    second,
    third,
  ]);

  expect(transcript).toStrictEqual({
    text: expect.stringMatching(/^a+end"\}\n\{"who":"caller","text":"Bye\."\}$/u),
    lines: [second, third],
  });
});

test('it leaves out a tool result that passes the limit, and all before it', () => {
  const ctx = setupTest();
  const last = ctx.buildLine('last', { who: 'caller', text: 'Bye.' });

  const transcript = collectTranscript([
    ctx.buildLine('first', { who: 'caller', text: 'Hello.' }),
    ctx.buildLine('second', { who: 'tool', text: 'x'.repeat(32_000) }),
    last,
  ]);

  expect(transcript).toStrictEqual({ text: '{"who":"caller","text":"Bye."}', lines: [last] });
});

test('it marks a line that was cut short', () => {
  const ctx = setupTest();
  const line = { ...ctx.buildLine('one', { who: 'you', text: 'In Nov' }), isCutShort: true };

  expect(collectTranscript([line]).text).toBe(
    '{"who":"you (interrupted, playback unknown)","text":"In Nov"}',
  );
});

test('it gives nothing for a call on which nothing was said', () => {
  expect(collectTranscript([])).toStrictEqual({ text: '', lines: [] });
});
