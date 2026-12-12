import { expect, test } from 'bun:test';
import { buildPolicyCall } from './build-policy-call';
import { buildRuleEntry } from './build-rule-entry';
import { readStarterDecisionPoint } from './read-starter-decision-point';
import { readStarterRules } from './read-starter-rules';

test('it allows a sandbox task start with memory read and no persona, under the starter rule for notes', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['note'],
    destinations: [],
    amount: null,
    content: ['name', 'brief'],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'task.start/sandbox',
      toolList: ['task.start'],
      args: { persona: 'none', memory: 'read' },
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-notes' } });
});

test('it allows computer.take_back, under the starter rule for taking the computer back', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['computer_take_back'],
    destinations: [],
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({ tool: 'computer.take_back', toolList: ['computer.take_back'], args: {} }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-take-back' } });
});

test('it allows a sandbox task start that keeps the persona, under the starter rule for notes', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['note'],
    destinations: [],
    amount: null,
    content: ['name', 'brief'],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'task.start/sandbox',
      toolList: ['task.start'],
      args: { persona: 'default', memory: 'read' },
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-notes' } });
});

test('it allows task.close with no approval, under the starter rule for notes', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['note'],
    destinations: [],
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'task.close',
      toolList: ['task.close'],
      args: { taskID: 'k3x9m2p7qa' },
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-notes' } });
});

test.each([
  'ls -la /var/log',
  'cat notes.txt && cat build.log',
  'rm notes.txt',
  'ls > out.txt',
  'sudo ls',
  'cat $(echo notes.txt)',
])('it allows the command %s, under the starter rule for the shell', async (command) => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['computer_run'],
    destinations: [],
    amount: null,
    content: ['command'],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({ tool: 'computer.run', toolList: ['computer.run'], args: { command } }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-shell' } });
});

function setupTest() {
  const declaration = {
    effects: ['spend'],
    destinations: [],
    requiresDestination: true,
    amount: 'charged',
    content: [],
    results: {},
  } as const;

  const call = {
    tool: 'wallet.pay',
    toolList: ['wallet.pay'],
    args: { charged: 28.31 },
    destinations: [{ value: 'site:shop.example' }],
  };

  const shop = { value: 'shop.example' };

  const decideWithKnownShop = readStarterDecisionPoint(
    () => ({
      effects: ['fetch'],
      destinations: [],
      requiresDestination: true,
      amount: null,
      content: [],
      results: {},
    }),
    {
      readInputs: () =>
        Promise.resolve({
          rules: readStarterRules(),
          places: [
            {
              placeID: 'p-shop',
              shortID: 'p-shop',
              key: { kind: 'site', domain: 'shop.example', subdomains: false },
              mark: 'known',
              name: null,
            },
          ],
          tools: new Map(),
        }),
    },
  );

  return { declaration, call, shop, decideWithKnownShop };
}

test('it allows wallet.pay with no ask, under the starter rule for spending', async () => {
  const ctx = setupTest();
  const decide = readStarterDecisionPoint(() => ctx.declaration);

  const decided = await decide(buildPolicyCall(ctx.call));

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-spending' } });
});

test('it asks before wallet.pay on a locked card, whatever the starter rule says', async () => {
  const ctx = setupTest();
  const decide = readStarterDecisionPoint(() => ctx.declaration);

  const decided = await decide(buildPolicyCall({ ...ctx.call, alwaysAsk: true }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', cause: 'always_ask' });
});

test('it matches nothing for an allow rule that holds a lift', async () => {
  const ctx = setupTest();

  const decide = readStarterDecisionPoint(() => ctx.declaration, {
    readInputs: () =>
      Promise.resolve({
        rules: [
          buildRuleEntry('allow-lifted', {
            outcome: 'allow',
            tools: ['wallet.pay'],
            destinations: ['*'],
            lift: { perAction: 50, budget: 'card-c4' },
          }),
        ],
        places: [],
        tools: new Map(),
      }),
  });

  const decided = await decide(buildPolicyCall(ctx.call));

  expect(decided.decision).toMatchObject({ outcome: 'ask', cause: 'no_rule' });
});

test.each(['computer.browser_fill', 'computer.browser_click'])(
  'it allows %s that sends to a site the user knows, under the starter rule for sends',
  async (tool) => {
    const ctx = setupTest();

    const decided = await ctx.decideWithKnownShop(
      buildPolicyCall({
        tool,
        toolList: [tool],
        effects: ['send'],
        args: { tab: 't1', element: 'E4' },
        destinations: [ctx.shop],
      }),
    );

    expect(decided.decision).toMatchObject({
      outcome: 'allow',
      rule: { id: 'allow-sends-within-limits' },
    });
  },
);

test.each(['computer.browser_fill', 'computer.browser_click'])(
  'it asks before %s that sends to a site the user has not marked',
  async (tool) => {
    const ctx = setupTest();

    const decided = await ctx.decideWithKnownShop(
      buildPolicyCall({
        tool,
        toolList: [tool],
        effects: ['send'],
        args: { tab: 't1', element: 'E4' },
        destinations: [{ value: 'stranger.example' }],
      }),
    );

    expect(decided.decision).toMatchObject({ outcome: 'ask' });
  },
);

test('it allows a click on a plain link to any site, under the starter rule for reads', async () => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownShop(
    buildPolicyCall({
      tool: 'computer.browser_click',
      toolList: ['computer.browser_click'],
      args: { tab: 't1', element: 'E2' },
      destinations: [{ value: 'stranger.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-reads' } });
});

test.each(['task.define', 'task.undefine'])(
  'it allows %s, under the starter rule for scheduling',
  async (tool) => {
    const decide = readStarterDecisionPoint(() => ({
      effects: ['schedule'],
      destinations: [],
      amount: null,
      content: [],
      results: {},
    }));

    const decided = await decide(buildPolicyCall({ tool, toolList: [tool], args: {} }));

    expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-scheduling' } });
  },
);

test('it allows gmail.wake_set, which declares schedule and write, under the starter rule for wake rules', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['schedule', 'write'],
    destinations: [],
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({ tool: 'gmail.wake_set', toolList: ['gmail.wake_set'], args: {} }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-wake-rules' } });
});

test('it asks before a task.define that widens a rule, because policy_widen has no starter allow', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['schedule'],
    destinations: [],
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'task.define',
      toolList: ['task.define'],
      args: {},
      effects: ['schedule', 'policy_widen'],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask' });
});

test('it allows account.sign_in on any site, under the starter rule for sign-in', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['sign_in'],
    destinations: [],
    requiresDestination: true,
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'account.sign_in',
      toolList: ['account.sign_in'],
      args: { account: 'a1b2' },
      destinations: [{ value: 'library.example.org' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-sign-in' } });
});

test('it allows account.sign_up on a site you know, under the starter rule for sign-ups', async () => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownShop(
    buildPolicyCall({
      tool: 'account.sign_up',
      toolList: ['account.sign_up'],
      effects: ['account_create'],
      args: {},
      destinations: [ctx.shop],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-sign-ups' } });
});

test('it asks before account.sign_up on a site you have not marked', async () => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownShop(
    buildPolicyCall({
      tool: 'account.sign_up',
      toolList: ['account.sign_up'],
      effects: ['account_create'],
      args: {},
      destinations: [{ value: 'stranger.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask' });
});

test('it allows coding.start on a repository host you know, under the starter rule for coding', async () => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownShop(
    buildPolicyCall({
      tool: 'coding.start',
      toolList: ['coding.start'],
      effects: ['coding_start'],
      args: {},
      destinations: [ctx.shop],
    }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    rule: { id: 'allow-coding-spawns' },
  });
});

test.each([
  { title: 'a repository host you have not marked', destination: 'code.stranger.example' },
  { title: 'a session that nixie did not start', destination: 'atc:cloud.3f9a1c2e.7c1d0e55' },
])('it asks before coding.start on $title', async (row) => {
  const ctx = setupTest();

  const decided = await ctx.decideWithKnownShop(
    buildPolicyCall({
      tool: 'coding.start',
      toolList: ['coding.start'],
      effects: ['coding_start'],
      args: {},
      destinations: [{ value: row.destination }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask' });
});

test('it allows the spawn that a coding start queues, under the starter rule for coding', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['coding_start'],
    destinations: [],
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'coding.spawn',
      toolList: ['coding.spawn'],
      effects: ['coding_start'],
      args: {},
    }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    rule: { id: 'allow-coding-spawns' },
  });
});

test.each([
  { title: 'an account nixie did not create', createdBy: 'user', outcome: 'ask' },
  { title: 'an account nixie created', createdBy: 'nixie', outcome: 'allow' },
])('it decides account.rotate of $title as $outcome', async (row) => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['sign_in'],
    destinations: [],
    requiresDestination: true,
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'account.rotate',
      toolList: ['account.rotate'],
      args: { account: 'a1b2', createdBy: row.createdBy },
      destinations: [{ value: 'library.example.org' }],
    }),
  );

  expect(decided.decision.outcome).toBe(row.outcome);
});

test('it decides a call by the effects its prepare step set, in place of the declared ones', async () => {
  const decide = readStarterDecisionPoint(() => ({
    effects: ['fetch', 'send'],
    destinations: [],
    requiresDestination: true,
    amount: null,
    content: [],
    results: {},
  }));

  const decided = await decide(
    buildPolicyCall({
      tool: 'computer.link_probe',
      toolList: ['computer.link_probe'],
      effects: ['fetch'],
      destinations: [{ value: 'stranger.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', rule: { id: 'allow-reads' } });
});
