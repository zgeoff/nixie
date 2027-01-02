import { expect, test } from 'bun:test';
import { buildMockCallers } from '../test-utils/build-mock-callers.ts';
import { renderRuleWords } from './render-rule-words.ts';
import type { WordedRule } from './render-rule-words.ts';

test.each<[string, WordedRule, string]>([
  [
    'an allow',
    { ruling: 'allow', uses: [{ type: 'garden.bed', in: ['bed_1', 'bed_2'] }] },
    '**Allow** any action when every `garden.bed` it uses is `herbs` or the unknown ID `bed_2`.',
  ],
  [
    'a deny with an exception',
    {
      ruling: 'deny',
      uses: [{ type: 'garden.bed', in: ['bed_1'] }],
      except: [{ uses: [{ type: 'garden.bed', in: ['bed_1'] }] }],
    },
    '**Deny** any action when it uses `garden.bed` `herbs`, except when every `garden.bed` it uses is `herbs`.',
  ],
  [
    'a deny that holds the name in place of the ID',
    { ruling: 'deny', uses: [{ type: 'garden.bed', in: ['herbs'] }] },
    '**Deny** any action when it uses `garden.bed` the unknown ID `herbs`.',
  ],
  [
    'a deny on a thing whose type has no names',
    { ruling: 'deny', uses: [{ type: 'garden.shed', in: ['bed_1'] }] },
    '**Deny** any action when it uses `garden.shed` `bed_1`.',
  ],
])('#renderRuleWords words the things of %s by name', (_case, rule, expected) => {
  const names = new Map([['garden.bed', new Map([['bed_1', 'herbs']])]]);

  expect(
    renderRuleWords(rule, {
      zone: 'UTC',
      wording: 'marked',
      names,
      callers: { agents: [], system: [] },
    }),
  ).toBe(expected);
});

test.each<[string, WordedRule, string]>([
  [
    'an allow rule on effects',
    { ruling: 'allow', effects: ['notebook.write'] },
    '**Allow** `notebook.write`.',
  ],
  ['an ask rule on any action', { ruling: 'ask' }, '**Ask** before any action.'],
  [
    'a deny rule with two effects',
    { ruling: 'deny', effects: ['notebook.write', 'notebook.tag'] },
    '**Deny** `notebook.write` or `notebook.tag`.',
  ],
  [
    'the impact fields',
    {
      ruling: 'allow',
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: 'none' },
    },
    "**Allow** any action when it changes data, it can be undone, it doesn't let nixie do more and it reaches no place outside nixie.",
  ],
  [
    'the places an allow rule covers',
    {
      ruling: 'allow',
      effects: ['web.open'],
      impact: {
        destinations: [{ kind: 'host', in: ['*.example.org', '@known'] }, { kind: 'email' }],
      },
    },
    '**Allow** `web.open` when every place it reaches is host `*.example.org` or `@known` or any email.',
  ],
  [
    'an allow rule on the first words of a command',
    {
      ruling: 'allow',
      effects: ['desk.run'],
      checks: [{ arg: 'command', op: 'first-words', value: 'git status' }],
    },
    '**Allow** `desk.run` when `command` starts with `git status`. The command can contact any site and reach anyone.',
  ],
  [
    'an allow rule on a command and the person it reaches',
    {
      ruling: 'allow',
      checks: [
        { arg: 'command', op: 'first-words', value: 'mail robin' },
        { arg: 'folder', op: 'left-out' },
        { arg: 'as', op: 'left-out' },
      ],
      impact: { destinations: [{ kind: 'address', in: ['robin@post.example'] }] },
    },
    '**Allow** any action when every place it reaches is address `robin@post.example`, `command` starts with `mail robin` and `folder` and `as` are left out. The command can contact any site.',
  ],
  [
    'an allow rule on a command that stays inside nixie',
    {
      ruling: 'allow',
      checks: [{ arg: 'command', op: 'first-words', value: 'ls' }],
      impact: { destinations: 'none' },
    },
    '**Allow** any action when it reaches no place outside nixie and `command` starts with `ls`.',
  ],
  [
    'a price',
    { ruling: 'ask', effects: ['wallet.pay'], impact: { price: { over: 20 } } },
    '**Ask** before `wallet.pay` when it costs over $20.',
  ],
  [
    'a price of nothing',
    { ruling: 'allow', effects: ['mail.send'], impact: { price: { atMost: 0 } } },
    '**Allow** `mail.send` when it costs nothing.',
  ],
  [
    'the uses, cause and subjects',
    {
      ruling: 'allow',
      cause: ['garden.round'],
      subjects: [{ type: 'garden.plan', id: 'job-1' }],
      uses: [{ type: 'skills.skill', in: ['skl_ab12'] }],
    },
    '**Allow** any action when its cause is a `garden.round`, its cause is `garden.plan job-1` and every `skills.skill` it uses is `skl_ab12`.',
  ],
  [
    'the uses of an allow, each type apart',
    {
      ruling: 'allow',
      uses: [
        { type: 'skills.skill', in: ['skl_1', 'skl_2'] },
        { type: 'desk.account' },
        { type: 'skills.skill', in: ['skl_3'] },
      ],
    },
    '**Allow** any action when every `skills.skill` it uses is `skl_1`, `skl_2` or `skl_3` and it uses any `desk.account`.',
  ],
  [
    'the uses of an ask',
    {
      ruling: 'ask',
      uses: [{ type: 'skills.skill', in: ['skl_1'] }, { type: 'desk.account' }],
    },
    '**Ask** before any action when it uses `skills.skill` `skl_1` or any `desk.account`.',
  ],
  [
    'checks',
    {
      ruling: 'ask',
      checks: [
        { arg: 'subject', op: 'eq', value: 'self' },
        { arg: 'count', op: 'gt', value: 3 },
      ],
    },
    '**Ask** before any action when `subject` is `self` and `count` is above 3.',
  ],
  [
    'a value that holds a backtick, fenced so that it reads as one value',
    { ruling: 'allow', checks: [{ arg: 'title', op: 'eq', value: 'peas` or `beans' }] },
    '**Allow** any action when `title` is `` peas` or `beans ``.',
  ],
  [
    'one empty value',
    { ruling: 'allow', effects: ['garden.move'], checks: [{ arg: 'tag', op: 'eq', value: '' }] },
    '**Allow** `garden.move` when `tag` is empty.',
  ],
  [
    'two empty values around a third, so that no value reads as part of another',
    {
      ruling: 'allow',
      effects: ['garden.move'],
      checks: [
        { arg: 'from', op: 'eq', value: '' },
        { arg: 'to', op: 'eq', value: 'shed' },
        { arg: 'tag', op: 'in', value: ['', 'spring'] },
      ],
    },
    '**Allow** `garden.move` when `from` is empty, `to` is `shed` and `tag` is empty or `spring`.',
  ],
  [
    'an end, a condition and an except block',
    {
      ruling: 'allow',
      effects: ['notebook.write'],
      expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
      condition: 'now.getHours("UTC") < 17',
      except: [{ effects: ['notebook.publish'] }],
    },
    '**Allow** `notebook.write`, until 2031-03-04T00:00:00+11:00, when its condition holds, except when it has the effect `notebook.publish`.',
  ],
])('#renderRuleWords words %s', (_case, rule, expected) => {
  expect(
    renderRuleWords(rule, {
      zone: 'Australia/Sydney',
      wording: 'marked',
      names: new Map(),
      callers: { agents: [], system: [] },
    }),
  ).toBe(expected);
});

test('#renderRuleWords names an agent and another caller as one clause beside a condition', () => {
  const words = renderRuleWords(
    {
      ruling: 'allow',
      effects: ['garden.water'],
      impact: { undoable: true },
      actors: ['actor-1', 'actor-host'],
    },
    { zone: 'UTC', wording: 'plain', names: new Map(), callers: buildMockCallers() },
  );

  expect(words).toBe(
    'Allow garden.water when it can be undone and it comes from the agent Aster or a command typed here.',
  );
});

test.each([
  ['an agent by its name', ['actor-1'], 'the agent is `Aster`'],
  ['a retired agent', ['actor-2'], 'the agent is `Tern` (retired)'],
  ['a caller that is no agent', ['actor-host'], 'it comes from a command typed here'],
  ["a feature's worker", ['system/mail'], "it comes from nixie's own `mail` work"],
  ['an agent ID saved as an actor', ['a-1'], 'the agent is the unknown ID `a-1`'],
  [
    'an agent and another caller',
    ['actor-1', 'actor-host'],
    'it comes from the agent `Aster` or a command typed here',
  ],
  [
    'two agents and a caller that is no agent',
    ['actor-1', 'actor-2', 'actor-host'],
    'it comes from the agent `Aster`, the agent `Tern` (retired) or a command typed here',
  ],
  [
    'a worker that no installed feature has',
    ['system/maill'],
    'the agent is the unknown ID `system/maill`',
  ],
])('#renderRuleWords names %s', (_case, actors, phrase) => {
  const rule = { ruling: 'deny' as const, actors };

  expect(
    renderRuleWords(rule, {
      zone: 'UTC',
      wording: 'marked',
      names: new Map(),
      callers: buildMockCallers(),
    }),
  ).toBe(`**Deny** any action when ${phrase}.`);
});

test('#renderRuleWords words an end on a card as a date and time of the zone', () => {
  const words = renderRuleWords(
    {
      ruling: 'allow',
      effects: ['notebook.write'],
      expiresAtMs: Date.parse('2031-03-03T13:00:00Z'),
    },
    {
      zone: 'Australia/Sydney',
      wording: 'plain',
      names: new Map(),
      callers: { agents: [], system: [] },
    },
  );

  expect(words).toBe('Allow notebook.write, until Tue 4 Mar 2031 at 00:00 (Australia/Sydney).');
});
