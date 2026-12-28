import { expect, test } from 'bun:test';
import type { RuleBody } from '../types.ts';
import { pickLimitsNaming } from './pick-limits-naming.ts';

test.each([
  [
    { name: 'a', ruling: 'ask', actors: ['assistant'] },
    { name: 'a', ruling: 'ask' },
  ],
  [
    { name: 'b', ruling: 'deny', effects: ['mail.send'], actors: ['assistant', 'script'] },
    { name: 'b', ruling: 'deny', effects: ['mail.send'] },
  ],
  [
    { name: 'c', ruling: 'deny', condition: 'actor == "assistant"', note: 'The assistant.' },
    { name: 'c', ruling: 'deny', condition: 'actor == "assistant"', note: 'The assistant.' },
  ],
  [
    { name: 'd', ruling: 'ask', actors: ['assistant'], expiresAtMs: 200 },
    { name: 'd', ruling: 'ask', expiresAtMs: 200 },
  ],
  [
    {
      name: 'e',
      ruling: 'ask',
      actors: ['assistant'],
      except: [{ actors: ['assistant'], effects: ['mail.send'] }, { effects: ['notes.read'] }],
    },
    { name: 'e', ruling: 'ask', except: [{ effects: ['notes.read'] }] },
  ],
] satisfies [RuleBody, RuleBody][])(
  'it picks a limit that names the actor, as it holds one that no rule names: %j',
  (body, limit) => {
    expect(pickLimitsNaming([{ body }], 'assistant', 100)).toStrictEqual([limit]);
  },
);

test.each([
  [{ name: 'a', ruling: 'allow', actors: ['assistant'] }],
  [{ name: 'b', ruling: 'deny' }],
  [{ name: 'c', ruling: 'deny', actors: ['script'] }],
  [{ name: 'd', ruling: 'ask', actors: ['assistant'], expiresAtMs: 100 }],
  [{ name: 'e', ruling: 'ask', condition: 'impact.price > 5', note: 'Over five.' }],
] satisfies [RuleBody][])('it leaves out a rule that binds nobody new: %j', (body) => {
  expect(pickLimitsNaming([{ body }], 'assistant', 100)).toStrictEqual([]);
});

test('it leaves out a rule that can not be read, which holds every actor already', () => {
  expect(pickLimitsNaming([{ body: null }], 'assistant', 100)).toStrictEqual([]);
});
