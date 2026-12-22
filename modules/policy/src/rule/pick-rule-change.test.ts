import { expect, test } from 'bun:test';
import fc from 'fast-check';
import type { Effect, Rule, RuleCall, RuleChange } from '../types';
import { isRuleMatch } from './is-rule-match';
import { pickRuleChange } from './pick-rule-change';

test.each<[string, Rule | null, Rule | null, RuleChange]>([
  [
    'an owner alias in an exception',
    { id: 'mail', outcome: 'allow', except: [{ destinations: ['@self'] }] },
    { id: 'mail', outcome: 'allow', except: [{ destinations: ['@owner'] }] },
    'unchanged',
  ],
  [
    'a stored place-act rule that narrows to the assistant mailbox, like any allow rule',
    { id: 'place-act', outcome: 'allow', destinations: ['*'] },
    { id: 'place-act', outcome: 'allow', destinations: ['@assistant'] },
    'narrowing',
  ],
  [
    'a place-blocked rule that starts covering the assistant mailbox',
    { id: 'place-blocked', outcome: 'deny', destinations: ['evil.example'] },
    { id: 'place-blocked', outcome: 'deny', destinations: ['evil.example', '@assistant'] },
    'narrowing',
  ],
  [
    'an allow that drops its vault groups',
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['group-household'] },
    { id: 'allow-household', outcome: 'allow' },
    'widening',
  ],
  [
    'an allow that adds a vault group',
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['group-household'] },
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['group-household', 'group-nix'] },
    'widening',
  ],
  [
    'an allow that narrows its vault groups',
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['group-household', 'group-nix'] },
    { id: 'allow-household', outcome: 'allow', vaultGroups: ['group-nix'] },
    'narrowing',
  ],
  [
    'adding a deny',
    null,
    { id: 'deny-purges', outcome: 'deny', tools: ['mail.purge'] },
    'narrowing',
  ],
  ['adding an ask', null, { id: 'ask-deletes', outcome: 'ask', effects: ['delete'] }, 'narrowing'],
  ['adding an allow', null, { id: 'allow-reads', outcome: 'allow', effects: ['read'] }, 'widening'],
  [
    'removing an allow',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
    null,
    'narrowing',
  ],
  ['removing an ask', { id: 'ask-deletes', outcome: 'ask', effects: ['delete'] }, null, 'widening'],
  [
    'removing a deny',
    { id: 'deny-purges', outcome: 'deny', tools: ['mail.purge'] },
    null,
    'widening',
  ],
  [
    'a wider pattern on an allow',
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@team.example.com'],
    },
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*example.com'],
    },
    'widening',
  ],
  [
    'a keyword added to the destinations of an allow',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known', '@self'] },
    'widening',
  ],
  [
    'a keyword dropped from the destinations of an allow',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known', '@self'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known'] },
    'narrowing',
  ],
  [
    'a pattern in place of a keyword on an allow',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['sam@example.org'] },
    'widening',
  ],
  [
    'a keyword in place of a pattern on an allow',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['sam@example.org'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known'] },
    'widening',
  ],
  [
    'destinations written onto an allow that named none',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known'] },
    'narrowing',
  ],
  [
    'a bare wildcard in place of the keywords on an allow',
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['@known', '@self'] },
    { id: 'allow-sends', outcome: 'allow', effects: ['send'], destinations: ['*'] },
    'widening',
  ],
  [
    'a keyword added to the destinations of an ask',
    { id: 'ask-sends', outcome: 'ask', effects: ['send'], destinations: ['@known'] },
    { id: 'ask-sends', outcome: 'ask', effects: ['send'], destinations: ['@known', '@self'] },
    'narrowing',
  ],
  [
    'a keyword dropped from the destinations of a deny',
    { id: 'deny-sends', outcome: 'deny', effects: ['send'], destinations: ['@known', '@self'] },
    { id: 'deny-sends', outcome: 'deny', effects: ['send'], destinations: ['@known'] },
    'widening',
  ],
  [
    'a place dropped from the destinations of place-act',
    { id: 'place-act', outcome: 'allow', destinations: ['@self', 'library.example.org'] },
    { id: 'place-act', outcome: 'allow', destinations: ['@self'] },
    'narrowing',
  ],
  [
    'a place added to the destinations of place-act',
    { id: 'place-act', outcome: 'allow', destinations: ['@self'] },
    { id: 'place-act', outcome: 'allow', destinations: ['@self', 'library.example.org'] },
    'widening',
  ],
  [
    'a place added to the destinations of place-blocked',
    { id: 'place-blocked', outcome: 'deny', destinations: ['evil.example'] },
    { id: 'place-blocked', outcome: 'deny', destinations: ['evil.example', 'worse.example'] },
    'narrowing',
  ],
  [
    'a narrower pattern on an allow',
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@example.com'],
    },
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['pat*@example.com'],
    },
    'narrowing',
  ],
  [
    'an exact address in place of a pattern on an allow',
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@example.com'],
    },
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['pat@example.com'],
    },
    'narrowing',
  ],
  [
    'an exact address dropped from an allow',
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['pat@example.com', 'sam@example.com'],
    },
    {
      id: 'allow-team-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['pat@example.com'],
    },
    'narrowing',
  ],
  [
    'an exact page in place of a pattern on an allow, which no pattern keeps from permission',
    {
      id: 'allow-shop',
      outcome: 'allow',
      tools: ['web.fetch'],
      destinations: ['https://grocer.example/*'],
    },
    {
      id: 'allow-shop',
      outcome: 'allow',
      tools: ['web.fetch'],
      destinations: ['https://grocer.example/cart'],
    },
    'narrowing',
  ],
  [
    'a block removed from an ask',
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }, { tools: ['notes.delete'] }],
    },
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tools: ['notes.delete'] }],
    },
    'narrowing',
  ],
  [
    'every block removed from a deny',
    {
      id: 'deny-deletes',
      outcome: 'deny',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }],
    },
    { id: 'deny-deletes', outcome: 'deny', effects: ['delete'] },
    'narrowing',
  ],
  [
    'a block added to an ask',
    { id: 'ask-deletes', outcome: 'ask', effects: ['delete'] },
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }],
    },
    'widening',
  ],
  [
    'a block changed on a deny',
    {
      id: 'deny-deletes',
      outcome: 'deny',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }],
    },
    {
      id: 'deny-deletes',
      outcome: 'deny',
      effects: ['delete'],
      except: [{ tasks: ['tidy-photos'] }],
    },
    'widening',
  ],
  [
    'a block added to an allow',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], except: [{ tools: ['mail.read'] }] },
    'narrowing',
  ],
  [
    'a block removed from an allow',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], except: [{ tools: ['mail.read'] }] },
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
    'widening',
  ],
  [
    'a block changed on an allow',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], except: [{ tools: ['mail.read'] }] },
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], except: [{ tools: ['notes.read'] }] },
    'widening',
  ],
  [
    'the same blocks in another order',
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tools: ['notes.delete'] }, { tasks: ['tidy-downloads'] }],
    },
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }, { tools: ['notes.delete'] }],
    },
    'unchanged',
  ],
  [
    'a block removed from an ask that also narrows its effects to fewer calls',
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete', 'send'],
      except: [{ tasks: ['tidy-downloads'] }],
    },
    { id: 'ask-deletes', outcome: 'ask', effects: ['delete'] },
    'widening',
  ],
  [
    'a block removed from an ask that also widens its effects to more calls',
    {
      id: 'ask-deletes',
      outcome: 'ask',
      effects: ['delete'],
      except: [{ tasks: ['tidy-downloads'] }],
    },
    { id: 'ask-deletes', outcome: 'ask', effects: ['delete', 'send'] },
    'narrowing',
  ],
  [
    'a block added to an allow that also adds an effect',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
    {
      id: 'allow-reads',
      outcome: 'allow',
      effects: ['read', 'fetch'],
      except: [{ tools: ['mail.read'] }],
    },
    'widening',
  ],
  [
    'a wider pattern on an ask',
    { id: 'ask-net-mail', outcome: 'ask', tools: ['mail.send'], destinations: ['pat@example.net'] },
    { id: 'ask-net-mail', outcome: 'ask', tools: ['mail.send'], destinations: ['*.net'] },
    'narrowing',
  ],
  [
    'a narrower pattern on a deny',
    { id: 'deny-net-mail', outcome: 'deny', tools: ['mail.send'], destinations: ['*.net'] },
    {
      id: 'deny-net-mail',
      outcome: 'deny',
      tools: ['mail.send'],
      destinations: ['pat@example.net'],
    },
    'widening',
  ],
  [
    'an effect added to an allow',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'] },
    { id: 'allow-reads', outcome: 'allow', effects: ['read', 'fetch'] },
    'widening',
  ],
  [
    'a source added to an allow',
    { id: 'allow-own-memories', outcome: 'allow', tools: ['memory.remember'], sources: ['owner'] },
    {
      id: 'allow-own-memories',
      outcome: 'allow',
      tools: ['memory.remember'],
      sources: ['owner', 'outside'],
    },
    'widening',
  ],
  [
    'a check added to an allow',
    { id: 'allow-starts', outcome: 'allow', tools: ['task.start/sandbox'] },
    {
      id: 'allow-starts',
      outcome: 'allow',
      tools: ['task.start/sandbox'],
      checks: [{ arg: 'memory', op: 'eq', value: 'none' }],
    },
    'narrowing',
  ],
  [
    'an allow check from a list to one of its values',
    {
      id: 'allow-models',
      outcome: 'allow',
      tools: ['task.start/sandbox'],
      checks: [{ arg: 'model', op: 'in', value: ['glm', 'sol'] }],
    },
    {
      id: 'allow-models',
      outcome: 'allow',
      tools: ['task.start/sandbox'],
      checks: [{ arg: 'model', op: 'eq', value: 'glm' }],
    },
    'narrowing',
  ],
  [
    'an allow narrowed from a tool to one of its variants',
    { id: 'allow-starts', outcome: 'allow', tools: ['task.start'] },
    { id: 'allow-starts', outcome: 'allow', tools: ['task.start/sandbox'] },
    'narrowing',
  ],
  [
    'an allow on the write effect that comes to name skill.write',
    { id: 'allow-writes', outcome: 'allow', effects: ['write'] },
    { id: 'allow-writes', outcome: 'allow', effects: ['write'], tools: ['skill.write'] },
    'narrowing',
  ],
  [
    'an allow on skill.write that comes to cover the whole write effect',
    { id: 'allow-writes', outcome: 'allow', effects: ['write'], tools: ['skill.write'] },
    { id: 'allow-writes', outcome: 'allow', effects: ['write'] },
    'widening',
  ],
  [
    'a stricter outcome over the same match',
    { id: 'mail-rule', outcome: 'ask', tools: ['mail.send'] },
    { id: 'mail-rule', outcome: 'deny', tools: ['mail.send'] },
    'narrowing',
  ],
  [
    'a stricter outcome over a narrower match',
    { id: 'mail-rule', outcome: 'ask', tools: ['mail.*'] },
    { id: 'mail-rule', outcome: 'deny', tools: ['mail.send'] },
    'widening',
  ],
  [
    'an allow turned into an ask over a narrower match',
    { id: 'mail-rule', outcome: 'allow', tools: ['mail.*'] },
    { id: 'mail-rule', outcome: 'ask', tools: ['mail.send'] },
    'narrowing',
  ],
  [
    'a looser outcome over the same match',
    { id: 'mail-rule', outcome: 'deny', tools: ['mail.send'] },
    { id: 'mail-rule', outcome: 'ask', tools: ['mail.send'] },
    'widening',
  ],
  [
    'a sooner expiry',
    {
      id: 'allow-invites',
      outcome: 'allow',
      tools: ['calendar.invite'],
      expires: '2026-11-08T00:00:00.000Z',
    },
    {
      id: 'allow-invites',
      outcome: 'allow',
      tools: ['calendar.invite'],
      expires: '2026-11-07T18:00:00.000Z',
    },
    'narrowing',
  ],
  [
    'an edit to the CEL condition of an ask',
    { id: 'ask-big-sends', outcome: 'ask', tools: ['mail.send'], cel: 'size(args.to) > 20' },
    { id: 'ask-big-sends', outcome: 'ask', tools: ['mail.send'], cel: 'size(args.to) > 10' },
    'widening',
  ],
  [
    'a CEL condition added to a deny',
    { id: 'deny-big-sends', outcome: 'deny', tools: ['mail.send'] },
    { id: 'deny-big-sends', outcome: 'deny', tools: ['mail.send'], cel: 'size(args.to) > 20' },
    'widening',
  ],
  [
    'a destination dropped from an allow that keeps its condition',
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@school.example', 'sam@example.org'],
      cel: 'args.n < 3',
      note: 'Small sends.',
    },
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@school.example'],
      cel: 'args.n < 3',
      note: 'Small sends.',
    },
    'narrowing',
  ],
  [
    'a destination added to an allow that keeps its condition',
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@school.example'],
      cel: 'args.n < 3',
      note: 'Small sends.',
    },
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      destinations: ['*@school.example', 'sam@example.org'],
      cel: 'args.n < 3',
      note: 'Small sends.',
    },
    'widening',
  ],
  [
    'an allow with a condition that becomes an ask with the same condition',
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      cel: 'args.n < 3',
      note: 'n.',
    },
    { id: 'allow-term-mail', outcome: 'ask', tools: ['mail.send'], cel: 'args.n < 3', note: 'n.' },
    'narrowing',
  ],
  [
    'an allow with a condition that becomes a deny with the same condition',
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      cel: 'args.n < 3',
      note: 'n.',
    },
    { id: 'allow-term-mail', outcome: 'deny', tools: ['mail.send'], cel: 'args.n < 3', note: 'n.' },
    'narrowing',
  ],
  [
    'a condition removed from an allow',
    {
      id: 'allow-term-mail',
      outcome: 'allow',
      tools: ['mail.send'],
      cel: 'args.n < 3',
      note: 'n.',
    },
    { id: 'allow-term-mail', outcome: 'allow', tools: ['mail.send'] },
    'widening',
  ],
  [
    'a note edit',
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], note: 'Reading is harmless.' },
    { id: 'allow-reads', outcome: 'allow', effects: ['read'], note: 'Reading changes nothing.' },
    'unchanged',
  ],
  [
    'a note edit on a rule with a CEL condition',
    {
      id: 'deny-big-sends',
      outcome: 'deny',
      tools: ['mail.send'],
      cel: 'size(args.to) > 20',
      note: 'Large sends wait.',
    },
    {
      id: 'deny-big-sends',
      outcome: 'deny',
      tools: ['mail.send'],
      cel: 'size(args.to) > 20',
      note: 'Large sends never go out.',
    },
    'unchanged',
  ],
  [
    'the same lists in another order',
    { id: 'allow-reads', outcome: 'allow', effects: ['read', 'fetch'] },
    { id: 'allow-reads', outcome: 'allow', effects: ['fetch', 'read'] },
    'unchanged',
  ],
  [
    'an added lift',
    { id: 'allow-groceries', outcome: 'allow', tools: ['shop.order'] },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    'narrowing',
  ],
  [
    'a higher cap per action in a lift',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 30, budget: 'shopping-month' },
    },
    'unchanged',
  ],
  [
    'another budget in a lift',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-week' },
    },
    'unchanged',
  ],
  [
    'a removed lift',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    { id: 'allow-groceries', outcome: 'allow', tools: ['shop.order'] },
    'widening',
  ],
  [
    'a lower cap per action in a lift',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 10, budget: 'shopping-month' },
    },
    'unchanged',
  ],
  [
    'a lower cap per action beside a wider pattern',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      destinations: ['*@grocer.example'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      destinations: ['*'],
      lift: { perAction: 10, budget: 'shopping-month' },
    },
    'widening',
  ],
  [
    'the same lift',
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
    },
    {
      id: 'allow-groceries',
      outcome: 'allow',
      tools: ['shop.order'],
      lift: { perAction: 20, budget: 'shopping-month' },
      note: 'Weekly food.',
    },
    'unchanged',
  ],
  [
    'an exact command that chains another command on an allow of a pattern',
    {
      id: 'allow-reads',
      outcome: 'allow',
      tools: ['computer.run'],
      checks: [{ arg: 'command', op: 'matches', value: 'ls *' }],
    },
    {
      id: 'allow-reads',
      outcome: 'allow',
      tools: ['computer.run'],
      checks: [{ arg: 'command', op: 'eq', value: 'ls x; rm -rf notes' }],
    },
    'widening',
  ],
  [
    'an exact command inside an allow of a pattern',
    {
      id: 'allow-reads',
      outcome: 'allow',
      tools: ['computer.run'],
      checks: [{ arg: 'command', op: 'matches', value: 'ls *' }],
    },
    {
      id: 'allow-reads',
      outcome: 'allow',
      tools: ['computer.run'],
      checks: [{ arg: 'command', op: 'eq', value: 'ls -la' }],
    },
    'narrowing',
  ],
])('it classifies %s', (_label, before, after, change) => {
  expect(pickRuleChange(before, after)).toBe(change);
});

test('it never calls a change that matches a call on the wider side a narrowing, over rules with blocks', () => {
  const effects: readonly Effect[] = ['read', 'send', 'delete'];
  const tools = ['mail.send', 'files.delete', 'notes.delete'];
  const tasks = ['tidy-downloads', 'morning'];

  const heldEffects: readonly (readonly Effect[])[] = [
    ['read'],
    ['delete'],
    ['read', 'send'],
    ['delete', 'send'],
  ];

  const fieldsArbitrary = {
    tools: fc.uniqueArray(fc.constantFrom(...tools, '*.delete'), { minLength: 1 }),
    effects: fc.uniqueArray(fc.constantFrom(...effects), { minLength: 1 }),
    tasks: fc.uniqueArray(fc.constantFrom(...tasks), { minLength: 1 }),
  };

  const blockArbitrary = fc
    .record(fieldsArbitrary, { requiredKeys: [] })
    .filter((block) => Object.keys(block).length > 0);

  const bodyArbitrary = fc.record(
    {
      ...fieldsArbitrary,
      except: fc.array(blockArbitrary, { minLength: 1, maxLength: 2 }),
    },
    { requiredKeys: [] },
  );

  const pairArbitrary = fc
    .tuple(fc.constantFrom('allow', 'ask', 'deny'), bodyArbitrary, bodyArbitrary)
    .map(([outcome, before, after]): [Rule, Rule] => [
      { id: 'x', outcome, ...before },
      { id: 'x', outcome, ...after },
    ]);

  const calls: RuleCall[] = tools.flatMap((tool) =>
    [null, ...tasks].flatMap((task) =>
      heldEffects.map((held): RuleCall => ({
        tool,
        effects: held,
        context: task === null ? 'conversation' : 'task',
        task,
        args: {},
        destinations: [],
        sources: [],
        contentArgs: [],
        at: 0,
      })),
    ),
  );

  fc.assert(
    fc.property(pairArbitrary, ([before, after]) => {
      const change = pickRuleChange(before, after);

      // a narrowing allow covers no call the old one left; a narrowing ask or deny leaves no call
      // the old one caught
      const wider = calls.filter((call) =>
        before.outcome === 'allow'
          ? isRuleMatch(after, call) && !isRuleMatch(before, call)
          : isRuleMatch(before, call) && !isRuleMatch(after, call),
      );

      expect(change === 'widening' || wider.length === 0).toBe(true);
    }),
  );
});
