import { expect, test } from 'bun:test';
import { buildMockCallers } from '../test-utils/build-mock-callers.ts';
import type { RuleBody } from '../types.ts';
import { toShownRule } from './to-shown-rule.ts';

test.each<[string, string, object]>([
  ['an agent', 'actor-1', { agents: ['agn_4t9q'] }],
  ['another caller', 'actor-host', { system: ['host'] }],
  ["a feature's worker", 'system/mail', { system: ['system/mail'] }],
  ['an agent ID saved as an actor', 'a-1', { system: ['unknown/a-1'] }],
  ['a caller name saved as an actor', 'host', { system: ['unknown/host'] }],
])('it shows %s as the rule would name it', (_case, actorID, shown) => {
  const body: RuleBody = { name: 'r', ruling: 'ask', actors: [actorID] };

  expect(toShownRule(body, buildMockCallers())).toStrictEqual({
    name: 'r',
    ruling: 'ask',
    ...shown,
  });
});

test('it leaves out each field that the saved rule leaves out, in an except block too', () => {
  const body: RuleBody = { name: 'r', ruling: 'ask', except: [{ actors: ['actor-1'] }] };

  expect(toShownRule(body, buildMockCallers())).toStrictEqual({
    name: 'r',
    ruling: 'ask',
    except: [{ agents: ['agn_4t9q'] }],
  });
});
