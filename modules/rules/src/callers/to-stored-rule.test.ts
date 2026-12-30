import { expect, expectTypeOf, test } from 'bun:test';
import { buildMockCallers } from '../test-utils/build-mock-callers.ts';
import type { RuleBody, RuleInput } from '../types.ts';
import { toStoredRule } from './to-stored-rule.ts';

test('it saves the actors of both lists together, each once', () => {
  const input: RuleInput = {
    name: 'r',
    ruling: 'ask',
    agents: ['agn_4t9q', 'a-1'],
    system: ['host', 'system/mail'],
    except: [{ agents: ['a-1'] }],
  };

  expect(toStoredRule(input, buildMockCallers())).toStrictEqual({
    body: {
      name: 'r',
      ruling: 'ask',
      actors: ['actor-1', 'actor-host', 'system/mail'],
      except: [{ actors: ['actor-1'] }],
    },
    unknown: { agents: [], system: [] },
  });
});

test('it gives each ID and name that no caller has', () => {
  const input: RuleInput = {
    name: 'r',
    ruling: 'ask',
    agents: ['agn_9kx3'],
    except: [{ system: ['garden'] }],
  };

  expect(toStoredRule(input, buildMockCallers()).unknown).toStrictEqual({
    agents: ['agn_9kx3'],
    system: ['garden'],
  });
});

test.each(['system/', 'system/maill'])(
  'it takes %s for no caller, as no installed feature has that worker',
  (name) => {
    const input: RuleInput = { name: 'r', ruling: 'deny', system: [name] };

    expect(toStoredRule(input, buildMockCallers()).unknown).toStrictEqual({
      agents: [],
      system: [name],
    });
  },
);

test('it keeps a written rule and a saved rule apart as types', () => {
  expectTypeOf<RuleInput>().not.toExtend<RuleBody>();
  expectTypeOf<RuleBody>().not.toExtend<RuleInput>();
});
