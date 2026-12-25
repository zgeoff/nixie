import { expect, test } from 'bun:test';
import { buildRuleBody } from './build-rule-body.ts';
import { buildRuleDraft } from './build-rule-draft.ts';
import type { RuleBody } from './types.ts';

test.each<[string, RuleBody]>([
  [
    'with every field that has an input',
    {
      name: 'mail to sam',
      ruling: 'allow',
      effects: ['mail.send', 'mail.*'],
      impact: {
        destinations: [{ kind: 'address', in: ['sam@shop.example', '*@garden.example'] }],
        price: { atMost: 12.5 },
      },
      cause: ['tasks.run'],
      subjects: [{ type: 'tasks.task', id: 'seed order' }],
      expiresAtMs: Date.UTC(2031, 5, 4, 8, 30),
      checks: [
        { arg: 'account', op: 'eq', value: 'work' },
        { arg: 'copies', op: 'in', value: ['a', 'b'] },
        { arg: 'to.address', op: 'matches', value: '*@garden.example' },
        { arg: 'command', op: 'first-words', value: 'git status' },
        { arg: 'folder', op: 'left-out' },
        { arg: 'pages', op: 'lt', value: 10 },
        { arg: 'pages', op: 'gt', value: 1 },
      ],
      note: 'Sam sells seeds.',
    },
  ],
  ['that reaches nowhere', { name: 'inside', ruling: 'ask', impact: { destinations: 'none' } }],
  [
    'for any place of a kind',
    {
      name: 'any host',
      ruling: 'deny',
      impact: { destinations: [{ kind: 'host' }] },
    },
  ],
  [
    'whose check values look like another type',
    {
      name: 'codes',
      ruling: 'allow',
      checks: [
        { arg: 'code', op: 'eq', value: '0012' },
        { arg: 'flag', op: 'eq', value: 'false' },
        { arg: 'amount', op: 'eq', value: 12 },
        { arg: 'urgent', op: 'eq', value: true },
        { arg: 'ids', op: 'in', value: [1, 2] },
      ],
    },
  ],
])(
  'it turns a rule %s into a draft and back to the same rule, with nothing in the JSON box',
  (_name, body) => {
    const draft = buildRuleDraft(body, 'Australia/Sydney', 'tasks.task');
    const back = buildRuleBody(draft, 'Australia/Sydney', 'tasks.task');

    expect({ rest: draft.rest, back }).toStrictEqual({ rest: '', back: { kind: 'built', body } });
  },
);

test('it shows a thing of the implied type by its ID alone, unless the ID would read as more', () => {
  const draft = buildRuleDraft(
    {
      name: 'a',
      ruling: 'ask',
      subjects: [
        { type: 'tasks.task', id: 'task-1' },
        { type: 'tasks.task', id: 'seed order' },
        { type: 'desk.account', id: 'acc-1' },
      ],
    },
    'UTC',
    'tasks.task',
  );

  expect(draft.partOf).toBe('task-1\ntasks.task seed order\ndesk.account acc-1');
});

test.each<[string, RuleBody, unknown]>([
  [
    'a field of its own',
    { name: 'a', ruling: 'ask', actors: ['host'], uses: [{ type: 'desk.account' }] },
    { actors: ['host'], uses: [{ type: 'desk.account' }] },
  ],
  [
    'a price with a lowest amount',
    { name: 'a', ruling: 'ask', impact: { price: { over: 20, atMost: 50 } } },
    { impact: { price: { over: 20, atMost: 50 } } },
  ],
  [
    'a place with a network range',
    {
      name: 'a',
      ruling: 'allow',
      impact: {
        undoable: true,
        destinations: [{ kind: 'origin', in: ['https://nas.example'], within: '192.168.1.0/24' }],
      },
    },
    {
      impact: {
        undoable: true,
        destinations: [{ kind: 'origin', in: ['https://nas.example'], within: '192.168.1.0/24' }],
      },
    },
  ],
  [
    'an end with a part of a minute',
    { name: 'a', ruling: 'ask', expiresAtMs: Date.UTC(2031, 5, 4, 8, 30, 12) },
    { expiresAtMs: Date.UTC(2031, 5, 4, 8, 30, 12) },
  ],
  [
    'a place that the lines would change',
    { name: 'a', ruling: 'ask', impact: { destinations: [{ kind: 'note', in: ['two\nlines'] }] } },
    { impact: { destinations: [{ kind: 'note', in: ['two\nlines'] }] } },
  ],
  [
    'an exception',
    { name: 'a', ruling: 'ask', except: [{ actors: ['host'] }] },
    { except: [{ actors: ['host'] }] },
  ],
])('it keeps %s in the JSON box, and saves it as it was', (_name, body, rest) => {
  const draft = buildRuleDraft(body, 'UTC', null);
  const shown: unknown = JSON.parse(draft.rest);

  expect({ rest: shown, back: buildRuleBody(draft, 'UTC', null) }).toStrictEqual({
    rest,
    back: { kind: 'built', body },
  });
});
