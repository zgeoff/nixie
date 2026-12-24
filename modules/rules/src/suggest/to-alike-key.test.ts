import { expect, test } from 'bun:test';
import type { RuleBody } from '../types.ts';
import { toAlikeKey } from './to-alike-key.ts';

function setupTest() {
  const body: RuleBody = {
    name: 'desk.mail',
    ruling: 'allow',
    effects: ['desk.mail', 'desk.read'],
    actors: ['assistant'],
    cause: ['threads.thread', 'tasks.task'],
    impact: {
      destinations: [
        { kind: 'address', in: ['kim@mail.example'] },
        { kind: 'host', in: ['api.post.example'] },
      ],
    },
    uses: [{ type: 'desk.account', in: ['acc_1', 'acc_2'] }],
    checks: [{ arg: 'tone', op: 'eq', value: 'warm' }],
  };

  return { body };
}

test.each<[string, Partial<RuleBody>]>([
  [
    'its lists in another order',
    {
      effects: ['desk.read', 'desk.mail'],
      cause: ['tasks.task', 'threads.thread'],
      impact: {
        destinations: [
          { kind: 'host', in: ['api.post.example'] },
          { kind: 'address', in: ['kim@mail.example'] },
        ],
      },
      uses: [{ type: 'desk.account', in: ['acc_2', 'acc_1'] }],
    },
  ],
  ['another value for a plain argument', { checks: [{ arg: 'tone', op: 'eq', value: 'cold' }] }],
])('it gives the same key to a rule with %s', (_title, changed) => {
  const ctx = setupTest();

  expect(toAlikeKey({ ...ctx.body, ...changed })).toBe(toAlikeKey(ctx.body));
});

test.each<[string, Partial<RuleBody>]>([
  ['another operation', { name: 'desk.post' }],
  ['another effect', { effects: ['desk.mail'] }],
  ['another actor', { actors: ['helper'] }],
  ['another cause type', { cause: ['threads.thread'] }],
  ['another place', { impact: { destinations: [{ kind: 'address', in: ['mo@mail.example'] }] } }],
  ['no place', { impact: { destinations: 'none' } }],
  ['another used thing', { uses: [{ type: 'desk.account', in: ['acc_1'] }] }],
  ['the first words of a command', { checks: [{ arg: 'run', op: 'first-words', value: 'ls' }] }],
])('it gives another key to a rule with %s', (_title, changed) => {
  const ctx = setupTest();

  expect(toAlikeKey({ ...ctx.body, ...changed })).not.toBe(toAlikeKey(ctx.body));
});
