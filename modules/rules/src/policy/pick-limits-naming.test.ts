import { expect, test } from 'bun:test';
import { pickRuling } from '../match/pick-ruling.ts';
import { buildMockConditionInput } from '../test-utils/build-mock-condition-input.ts';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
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
      except: [
        { actors: ['assistant'], effects: ['mail.send'] },
        { actors: ['script', 'assistant'], effects: ['mail.draft'] },
        { actors: ['script'], effects: ['mail.read'] },
        { effects: ['notes.read'] },
      ],
    },
    {
      name: 'e',
      ruling: 'ask',
      except: [
        { effects: ['mail.send'] },
        { effects: ['mail.draft'] },
        { effects: ['notes.read'] },
      ],
    },
  ],
  [
    {
      name: 'f',
      ruling: 'deny',
      condition: 'actor != "script"',
      note: 'Not the script.',
      except: [{ actors: ['assistant'], effects: ['mail.send'] }],
    },
    { name: 'f', ruling: 'deny', condition: 'actor != "script"', note: 'Not the script.' },
  ],
  [
    { name: 'g', ruling: 'deny', condition: 'actor != "assistant"', note: 'Everyone else.' },
    { name: 'g', ruling: 'deny', condition: 'actor != "assistant"', note: 'Everyone else.' },
  ],
  [
    {
      name: 'h',
      ruling: 'ask',
      actors: ['assistant'],
      condition: 'impact.price > 5',
      note: 'Over five.',
    },
    { name: 'h', ruling: 'ask', condition: 'impact.price > 5', note: 'Over five.' },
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
  [{ name: 'f', ruling: 'deny', condition: 'actor == "script"', note: 'The script.' }],
  [{ name: 'g', ruling: 'deny', condition: 'args.actor == "assistant"', note: 'An argument.' }],
  [
    {
      name: 'h',
      ruling: 'deny',
      actors: ['assistant'],
      condition: 'actor != "assistant"',
      note: 'Never holds.',
    },
  ],
  [{ name: 'i', ruling: 'ask', actors: ['assistant'], except: [{ actors: ['assistant'] }] }],
] satisfies [RuleBody][])('it leaves out a rule that holds no new actor: %j', (body) => {
  expect(pickLimitsNaming([{ body }], 'assistant', 100)).toStrictEqual([]);
});

// The card can't tell what such a condition reads of an action nobody has asked for yet.
test('it leaves out a condition that reads more than the actor, on a rule that lists no actors', () => {
  const body: RuleBody = {
    name: 'a',
    ruling: 'deny',
    condition: 'actor == "assistant" && operation == "mail.send"',
    note: 'The assistant sends none.',
  };

  expect(pickLimitsNaming([{ body }], 'assistant', 100)).toStrictEqual([]);
});

test.each([
  [{ name: 'a', ruling: 'ask', actors: ['assistant'] }],
  [{ name: 'b', ruling: 'ask', actors: ['assistant'], except: [{ actors: ['assistant'] }] }],
  [
    {
      name: 'c',
      ruling: 'ask',
      actors: ['assistant'],
      except: [{ actors: ['assistant'], effects: ['notebook.write'] }],
    },
  ],
  [{ name: 'd', ruling: 'deny', condition: 'actor == "assistant"', note: 'The assistant.' }],
  [{ name: 'e', ruling: 'deny', condition: 'actor == "script"', note: 'The script.' }],
  [{ name: 'f', ruling: 'deny', condition: 'actor != "assistant"', note: 'Everyone else.' }],
  [
    {
      name: 'g',
      ruling: 'deny',
      condition: 'actor != "script"',
      note: 'Not the script.',
      except: [{ actors: ['assistant'], effects: ['notebook.write'] }],
    },
  ],
] satisfies [RuleBody][])(
  'it picks a limit for an action just where the policy holds a new agent to the rule: %j',
  (body) => {
    const limits = pickLimitsNaming([{ body }], 'assistant', 0);

    // The new agent asks to write a note, and the assistant's asks and denies bind it.
    const ruled = pickRuling(
      [buildMockStoredRule(body)],
      buildMockRuledAction({ actorID: 'agent' }),
      () => ({ condition: buildMockConditionInput({ actor: 'agent' }) }),
      'assistant',
    );

    const isShownForNotes = limits.some(
      (limit) =>
        limit.except?.some((block) => block.effects?.includes('notebook.write') ?? true) !== true,
    );

    expect(isShownForNotes).toBe(ruled.credits.length > 0);
  },
);
