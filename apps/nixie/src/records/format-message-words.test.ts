import { expect, test } from 'bun:test';
import { formatMessageWords } from './format-message-words.ts';

function setupTest() {
  const senders = {
    user: { kind: 'user', actorID: 'you-1', actionID: 'post-1' },
    heard: { kind: 'heard', feature: 'calls' },
    thread: { kind: 'thread', threadID: 'conversation' },
    feature: { kind: 'feature', name: 'mail' },
  } as const;

  const wording = { zone: 'Australia/Melbourne', userWord: 'you', threadWord: 'nixie' };
  const atMs = Date.parse('2031-05-03T04:02:00Z');

  return {
    format: (from: keyof typeof senders, value: unknown) =>
      formatMessageWords({ from: senders[from], atMs, value }, wording),
  };
}

test.each([
  ['user', 'you, 3 May 2031 14:02: "Order the seed."'],
  ['heard', 'you, 3 May 2031 14:02: "Order the seed."'],
  ['thread', 'nixie, 3 May 2031 14:02: "Order the seed."'],
  ['feature', null],
] as const)('it words a message from %s', (from, words) => {
  const ctx = setupTest();

  expect(ctx.format(from, { text: 'Order\n the  seed.' })).toBe(words);
});

test('it cuts a long message', () => {
  const ctx = setupTest();

  expect(ctx.format('user', { text: 'x'.repeat(500) })).toBe(
    `you, 3 May 2031 14:02: "${'x'.repeat(120)}…"`,
  );
});

test('it gives nothing for a message that holds no words', () => {
  const ctx = setupTest();

  expect(ctx.format('user', null)).toBeNull();
});

test('it dates a message in the zone where it was written, even when it arrived later', () => {
  const ctx = setupTest();

  expect(
    ctx.format('user', {
      text: 'Keep it through tonight',
      zone: 'America/Los_Angeles',
      writtenAtMs: Date.parse('2031-05-03T01:02:00Z'),
    }),
  ).toBe('you, 2 May 2031 18:02 America/Los_Angeles: "Keep it through tonight"');
});

test('it falls back to the current zone for an unknown device zone', () => {
  const ctx = setupTest();

  expect(ctx.format('user', { text: 'Order seeds', zone: 'Unknown/Place' })).toBe(
    'you, 3 May 2031 14:02: "Order seeds"',
  );
});
