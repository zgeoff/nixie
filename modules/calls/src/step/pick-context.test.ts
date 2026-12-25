import { expect, test } from 'bun:test';
import { pickContext } from './pick-context.ts';

test('it gives the lines oldest first, each with who said it', () => {
  const picked = pickContext([
    { messageID: 'one', who: 'caller', text: 'When do the tulips go in?' },
    { messageID: 'two', who: 'you', text: 'In November.' },
  ]);

  expect(picked).toStrictEqual({
    text: 'Background information only. What was said on this call so far, oldest first:\n{"who":"caller","text":"When do the tulips go in?"}\n{"who":"you","text":"In November."}',
    messageIDs: ['one', 'two'],
  });
});

test('it leaves out a line past the size limit and keeps an older one that fits', () => {
  const picked = pickContext([
    { messageID: 'short', who: 'caller', text: 'Hello.' },
    { messageID: 'long', who: 'news', text: 'x'.repeat(24_000) },
  ]);

  expect(picked.messageIDs).toStrictEqual(['short']);
});

test('it gives nothing for a call on which nothing was said', () => {
  expect(pickContext([])).toStrictEqual({ text: null, messageIDs: [] });
});
