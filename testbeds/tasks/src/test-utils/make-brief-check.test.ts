import { expect, test } from 'bun:test';
import { makeBriefCheck } from './make-brief-check.ts';

test('it accepts a request whose user message is the brief, and refuses one without it', () => {
  const check = makeBriefCheck('Sort the socks.');

  expect([
    check({
      cacheKey: 'a',
      system: '',
      tools: [],
      messages: [{ role: 'user', text: 'Sort the socks.' }],
    }),
    check({ cacheKey: 'b', system: '', tools: [], messages: [{ role: 'user', text: 'Hello.' }] }),
  ]).toStrictEqual([true, false]);
});
