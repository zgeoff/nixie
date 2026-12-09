import { expect, onTestFinished, test } from 'bun:test';
import { defaultAPISettings, defaultApprovalSettings, runProposalStartChecks } from '@heynixie/api';
import { startTestRules } from '@heynixie/api/test-utils';
import { writeProposedRule } from '@heynixie/definitions';
import {
  readRecords,
  runProjectionRebuild,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import type { JSONObject } from '@heynixie/log/records';
import { ruleGroupNames } from '@heynixie/policy/rules';
import {
  answerProposal,
  buildProposeDeps,
  proposeInTransaction,
  readOpenProposals,
  readProposal,
  runProposalLapses,
} from '@heynixie/proposals';
import invariant from 'tiny-invariant';

async function setupTest(apiSettings = defaultAPISettings) {
  const rules = await startTestRules(apiSettings);

  const dayMs = 24 * 60 * 60 * 1000;

  const readProposedRules = async (cause: 'proposed_rule' | 'mandate' = 'proposed_rule') => {
    const open = await readOpenProposals(rules.log.writer.db, rules.clock.now());

    const rows = open.filter((row) => row.cause === cause);
    const handler = rules.deps.handlers.get('rule_change');

    invariant(handler, 'the server wires the rule change handler');

    const bodies = await handler.readBodies(rules.log.writer.db, rows);

    return rows.map((row) => ({ row, body: bodies.get(row.id) ?? null }));
  };

  const approveSend = async (to = 'sam@example.org', body = 'The report is attached.') => {
    const proposalID = await rules.ask({ to, body });

    await rules.answer(proposalID, 'approve');

    rules.clock.advance(dayMs);
  };

  // an approval whose check never ran, as after a crash between the answer and its check
  const approveWithoutCheck = async (to: string) => {
    const action = rules.deps.handlers.get('action');

    invariant(action, 'the server wires an action handler');

    const crashing = {
      ...rules.deps,
      handlers: new Map([
        ...rules.deps.handlers,
        [
          'action' as const,
          {
            ...action,
            approve: async (...args: Parameters<typeof action.approve>) => {
              const applied = await action.approve(...args);

              return applied.status === 'done'
                ? {
                    status: 'done' as const,
                    result: applied.result,
                    usedBy: applied.usedBy,
                    detail: applied.detail,
                    otherStakes: applied.otherStakes,
                  }
                : applied;
            },
          },
        ],
      ]),
    };

    const proposalID = await rules.ask({ to });
    const row = await readProposal(rules.log.writer.db, proposalID);

    invariant(row, 'the ask opened a proposal');

    await answerProposal(
      crashing,
      { proposalID, actionHash: row.actionHash, choice: 'approve', identityID: 'identity-1' },
      { passkey: { kind: 'host' } },
    );

    return proposalID;
  };

  return {
    ...rules,
    dayMs,
    readProposedRules,
    approveSend,
    approveWithoutCheck,
    rebuild: () => runProjectionRebuild(rules.log),
    runStartChecks: async () => {
      const started = await runProposalStartChecks(rules.context, rules.runInForceSeed);

      return started.checked;
    },

    // the lapse that the release before writes for every row of the rule change family
    writeOlderLapse: (proposalID: string) =>
      withWriteTransaction(rules.log.writer, (tx) =>
        writeRecordsInTransaction(tx, rules.log, [
          {
            kind: 'rules.change_lapsed',
            definitions: rules.context.definitions(),
            payload: { proposalID },
          },
        ]),
      ),
    runLapses: () => runProposalLapses(rules.deps),

    // A proposed rule whose sealed body an earlier release wrote, which the current rule writer
    // can no longer produce.
    proposeSealedRule: (rule: JSONObject) =>
      withWriteTransaction(rules.log.writer, async (tx) => {
        const actionHash = 'a'.repeat(64);

        const proposed = await proposeInTransaction(buildProposeDeps(rules.context), tx, {
          family: 'rule_change',
          kind: 'internal_change',
          cause: 'proposed_rule',
          riskClass: 'always_ask',
          actionHash,
          ruleHash: null,
          thread: null,
          taskID: null,
          deadlineAt: null,
          sameThing: null,
          intervalMs: 30 * dayMs,
        });

        await writeRecordsInTransaction(tx, rules.log, [
          {
            kind: 'rules.rule_proposed',
            definitions: rules.context.definitions(),
            payload: {
              proposalID: proposed.proposalID,
              shortID: proposed.shortID,
              groupHash: 'group-old',
              ruleHash: 'b'.repeat(64),
              actionHash,
              riskClass: 'always_ask',
              approvals: [],
              editOf: null,
            },
            erasable: { rule },
          },
        ]);

        return proposed.proposalID;
      }),

    // A mandate whose sealed rules an earlier release wrote.
    proposeSealedMandate: (rule: JSONObject) =>
      withWriteTransaction(rules.log.writer, async (tx) => {
        const actionHash = 'c'.repeat(64);
        const expires = rules.clock.now() + dayMs;

        const proposed = await proposeInTransaction(buildProposeDeps(rules.context), tx, {
          family: 'rule_change',
          kind: 'internal_change',
          cause: 'mandate',
          riskClass: 'always_ask',
          actionHash,
          ruleHash: null,
          thread: null,
          taskID: null,
          deadlineAt: expires,
          sameThing: null,
          intervalMs: null,
        });

        await writeRecordsInTransaction(tx, rules.log, [
          {
            kind: 'rules.mandate_proposed',
            definitions: rules.context.definitions(),
            payload: {
              proposalID: proposed.proposalID,
              shortID: proposed.shortID,
              mandateID: 'm1',
              ruleHashes: ['d'.repeat(64)],
              actionHash,
              riskClass: 'always_ask',
              expires,
              proposedBy: 'nixie',
            },
            erasable: { title: 'Triage sends', rules: [{ id: 'mandate-m1-1', ...rule }] },
          },
        ]);

        return proposed.proposalID;
      }),
  };
}

test('it proposes one rule that covers the 3 approved calls, with checks on scalar arguments only', async () => {
  const ctx = await setupTest();

  await ctx.approveSend('sam@example.org', 'The report is attached.');
  await ctx.approveSend('sam@example.org', 'The numbers changed.');
  await ctx.approveSend('sam@example.org', 'Thanks for the note.');

  const [proposed] = await ctx.readProposedRules();

  expect(proposed?.body).toStrictEqual({
    sentence: expect.stringContaining('**Allow** `test.send`'),
    fields: { covers: '3 approvals: 2 Nov, 3 Nov, 4 Nov', group: 'test.send to sam@example.org' },
    ruleSentence: null,
    approveLabel: 'Allow this rule',
    rule: {
      outcome: 'allow',
      tools: ['test.send'],
      contexts: ['conversation'],
      checks: [
        { arg: 'account', op: 'eq', value: 'work' },
        { arg: 'to', op: 'eq', value: 'sam@example.org' },
      ],
      destinations: ['sam@example.org'],
      sources: ['owner'],
    },
  });
});

test('it gives the proposed rule the always-ask risk class and no deadline', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [proposed] = await ctx.readProposedRules();

  expect([proposed?.row.riskClass, proposed?.row.deadlineAt]).toStrictEqual(['always_ask', null]);
});

test('it lapses a rule proposed by an answer after the configured days', async () => {
  const ctx = await setupTest({
    ...defaultAPISettings,
    approvals: {
      ...defaultApprovalSettings,
      lapseDays: { ...defaultApprovalSettings.lapseDays, rule_change: 5 },
    },
  });

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [proposed] = await ctx.readProposedRules();

  invariant(proposed, 'the third approval proposed a rule');

  expect(proposed.row.lapsesAt - proposed.row.createdAt).toBe(5 * ctx.dayMs);
});

test('it lapses a rule proposed by a start check after the configured days', async () => {
  const ctx = await setupTest({
    ...defaultAPISettings,
    approvals: {
      ...defaultApprovalSettings,
      lapseDays: { ...defaultApprovalSettings.lapseDays, rule_change: 9 },
    },
  });

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveWithoutCheck('sam@example.org');
  await ctx.runStartChecks();

  const [proposed] = await ctx.readProposedRules();

  invariant(proposed, 'the start check proposed a rule');

  expect(proposed.row.lapsesAt - proposed.row.createdAt).toBe(9 * ctx.dayMs);
});

test('it proposes nothing after 2 approved calls', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it proposes nothing when a call of the group was declined in the window', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();

  const declined = await ctx.ask({ to: 'sam@example.org' });

  await ctx.answer(declined, 'decline');
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it counts the approvals of one destination only', async () => {
  const ctx = await setupTest();

  await ctx.approveSend('sam@example.org');
  await ctx.approveSend('kim@example.org');
  await ctx.approveSend('sam@example.org');

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it counts no approval older than the window', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();

  ctx.clock.advance(40 * ctx.dayMs);

  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it opens no second proposal for a group while one is open', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toHaveLength(1);
});

test('it keeps the group quiet for 30 days after Not now', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [first] = await ctx.readProposedRules();

  invariant(first, 'the 3 approvals opened a proposal');

  await ctx.answer(first.row.id, 'decline');
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it proposes again once the quiet days after Not now have passed', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [first] = await ctx.readProposedRules();

  invariant(first, 'the 3 approvals opened a proposal');

  await ctx.answer(first.row.id, 'decline');

  ctx.clock.advance(31 * ctx.dayMs);

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toHaveLength(1);
});

test('it keeps the group quiet for 30 days after the proposal lapses', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  ctx.clock.advance(15 * ctx.dayMs);

  await ctx.runLapses();
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it keeps the group quiet for 30 days after the release before lapsed the open proposal', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [first] = await ctx.readProposedRules();

  invariant(first, 'the group proposed a rule');

  await ctx.writeOlderLapse(first.row.id);
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it proposes again once the quiet days after a lapse by the release before have passed', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [first] = await ctx.readProposedRules();

  invariant(first, 'the group proposed a rule');

  await ctx.writeOlderLapse(first.row.id);

  ctx.clock.advance(31 * ctx.dayMs);

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open.map((entry) => entry.row.id === first.row.id)).toStrictEqual([false]);
});

test('it withdraws the open proposal when a new call of the group is declined', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const declined = await ctx.ask({ to: 'sam@example.org' });

  await ctx.answer(declined, 'decline');

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it adds nothing to the group when a call is answered with Always allow', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();

  const asked = await ctx.ask({ to: 'sam@example.org' });

  await ctx.answer(asked, 'always_allow', { ruleHash: 'x' });

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it adds nothing to the group when a call is deferred', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();

  const asked = await ctx.ask({ to: 'sam@example.org' });

  await ctx.answer(asked, 'defer', { deferUntil: ctx.clock.now() + ctx.dayMs });

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it counts no call whose proposal a record forget emptied', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();

  const forgotten = await ctx.approveWithoutCheck('sam@example.org');

  await ctx.forgetAsk(forgotten);
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it proposes at start when a crash lost the check of the last answer', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveWithoutCheck('sam@example.org');

  const before = await ctx.readProposedRules();

  await ctx.runStartChecks();

  const after = await ctx.readProposedRules();

  expect([before.length, after.length]).toStrictEqual([0, 1]);
});

test('it checks no group again at start once its last answer was checked', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const checked = await ctx.runStartChecks();

  expect(checked).toBe(0);
});

test('it names the rule that an approval put in force on the row, the settlement and a rebuilt row', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [proposed] = await ctx.readProposedRules();

  invariant(proposed, 'the 3 approvals opened a proposal');

  await ctx.answer(proposed.row.id, 'approve');

  const live = await readProposal(ctx.log.writer.db, proposed.row.id);

  const settled = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['proposals.settled'],
  });

  await ctx.rebuild();

  const rebuilt = await readProposal(ctx.log.writer.db, proposed.row.id);

  const settlements = settled
    .map((entry) => entry.record.payload)
    .filter((payload) => payload['proposalID'] === proposed.row.id)
    .map((payload) => payload['usedBy']);

  expect(live?.usedBy).toStartWith('proposed-');
  expect([settlements, rebuilt?.usedBy]).toStrictEqual([[live?.usedBy], live?.usedBy]);
});

test('it puts the approved rule in force with the reason that the export carries', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [proposed] = await ctx.readProposedRules();

  invariant(proposed, 'the 3 approvals opened a proposal');

  const call = {
    tool: 'test.send',
    args: { to: 'sam@example.org', body: 'Hello', account: 'work' },
    destinations: [{ value: 'sam@example.org', replyTarget: false }],
  };

  const before = await ctx.decide(call);

  await ctx.answer(proposed.row.id, 'approve');
  await ctx.runInForceSeed();

  const after = await ctx.decide(call);
  const changes = await ctx.readRuntimeChanges();

  expect({ before: before.decision.outcome, after: after.decision.outcome, changes }).toStrictEqual(
    {
      before: 'ask',
      after: 'allow',
      changes: [{ reason: 'proposed after 3 approvals', changed_by: 'owner' }],
    },
  );
});

test('it withdraws the old proposal and opens a new one with the edited rule, which keeps the group', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  const edited = await ctx.editProposedRule(old.row.id, old.row.actionHash, {
    outcome: 'allow',
    tools: ['test.send'],
    destinations: ['*@example.org'],
  });

  const open = await ctx.readProposedRules();
  const withdrawn = await readProposal(ctx.log.writer.db, old.row.id);

  expect({
    edited: edited.status,
    state: withdrawn?.state,
    open: open.map((entry) => entry.body?.rule),
    covers: open.map((entry) => entry.body?.fields['covers']),
  }).toStrictEqual({
    edited: 'edited',
    state: 'withdrawn',
    open: [{ outcome: 'allow', tools: ['test.send'], destinations: ['*@example.org'] }],
    covers: ['3 approvals: 2 Nov, 3 Nov, 4 Nov'],
  });
});

test('it gives the edited proposal the lifting risk class when its rule lets an always-ask effect through', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  await ctx.editProposedRule(old.row.id, old.row.actionHash, {
    outcome: 'allow',
    tools: ['shop.buy'],
    effects: ['install_package'],
  });

  const open = await ctx.readProposedRules();

  expect(open.map((entry) => entry.row.riskClass)).toStrictEqual(['lifting']);
});

test('it keeps the group quiet after an edited proposal gets Not now', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  await ctx.editProposedRule(old.row.id, old.row.actionHash, {
    outcome: 'allow',
    tools: ['test.send'],
  });

  const [edited] = await ctx.readProposedRules();

  invariant(edited, 'the edit opened a proposal');

  await ctx.answer(edited.row.id, 'decline');
  await ctx.approveSend();

  const open = await ctx.readProposedRules();

  expect(open).toStrictEqual([]);
});

test('it refuses an edit against a hash the card no longer shows', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  const refused = await ctx.editProposedRule(old.row.id, 'stale', { outcome: 'allow' });

  expect(refused).toStrictEqual({ status: 'conflict', actionHash: old.row.actionHash });
});

test('it refuses an edit of a proposal that is closed', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  await ctx.answer(old.row.id, 'decline');

  const refused = await ctx.editProposedRule(old.row.id, old.row.actionHash, { outcome: 'allow' });

  expect(refused).toStrictEqual({ status: 'closed', state: 'declined' });
});

test.each([
  ['an ask rule', { outcome: 'ask', tools: ['test.send'] }],
  ['a rule with an unknown field', { outcome: 'allow', tone: 'warm' }],
  ['a rule with a tool list that is empty', { outcome: 'allow', tools: [] }],
])('it refuses an edit to %s as invalid', async (_name, rule) => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  const refused = await ctx.editProposedRule(old.row.id, old.row.actionHash, rule);

  expect(refused.status).toBe('invalid');
});

test.each([
  [
    'a condition with no note',
    { outcome: 'allow', tools: ['test.send'], cel: 'args.count < 3' },
    'cel: condition_note_missing',
  ],
  [
    'a condition outside the subset',
    { outcome: 'allow', tools: ['test.send'], cel: 'args.name.matches("a")', note: 'Matches.' },
    'cel: condition_not_allowed',
  ],
  [
    'a condition that does not parse',
    { outcome: 'allow', tools: ['test.send'], cel: 'args.count <', note: 'Broken.' },
    'cel: condition_syntax',
  ],
])('it refuses an edit to a rule with %s, with the fault code', async (_name, rule, fault) => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  const refused = await ctx.editProposedRule(old.row.id, old.row.actionHash, rule);

  expect(refused).toStrictEqual({
    status: 'invalid',
    faults: [expect.stringContaining(fault)],
  });
});

test('it opens a card with the note, the words and the expression of an edited rule that holds a condition', async () => {
  const ctx = await setupTest();

  await ctx.approveSend();
  await ctx.approveSend();
  await ctx.approveSend();

  const [old] = await ctx.readProposedRules();

  invariant(old, 'the 3 approvals opened a proposal');

  const edited = await ctx.editProposedRule(old.row.id, old.row.actionHash, {
    outcome: 'allow',
    tools: ['test.send'],
    cel: 'now.getHours("Europe/London") < 17',
    note: 'Only in the working day.',
  });

  const open = await ctx.readProposedRules();

  expect({
    edited: edited.status,
    risk: open.map((entry) => entry.row.riskClass),
    conditions: open.map((entry) => entry.body?.ruleConditions),
    sentence: open.map((entry) => entry.body?.sentence),
  }).toStrictEqual({
    edited: 'edited',
    risk: ['always_ask'],
    conditions: [
      [
        {
          rule: 0,
          note: 'Only in the working day.',
          noteBy: 'you',
          words: 'the hour in Europe/London is before 17',
          source: 'now.getHours("Europe/London") < 17',
        },
      ],
    ],
    sentence: ['**Allow** `test.send`, when its condition holds.'],
  });
});

test('it shows on the card of a proposed rule what the rule will not cover in memory', async () => {
  const ctx = await setupTest();

  const written = await withWriteTransaction(ctx.log.writer, (tx) =>
    writeProposedRule(tx, ctx.context, {
      groupHash: 'group-memory',
      rule: { outcome: 'allow', tools: ['memory.remember'], sources: ['owner'] },
      approvals: [],
      editOf: null,
    }),
  );

  const [proposed] = await ctx.readProposedRules();

  expect(proposed?.row.id).toBe(written.proposalID);
  expect(proposed?.body?.fields['rule 1 will not cover']).toInclude('a pin');
});

test('it shows a vault group on the card of a proposed rule by its name', async () => {
  const ctx = await setupTest();

  ruleGroupNames.set(() => Promise.resolve(new Map([['k3m9q2x7wa', 'household']])));

  onTestFinished(() => {
    ruleGroupNames.set(null);
  });

  await withWriteTransaction(ctx.log.writer, (tx) =>
    writeProposedRule(tx, ctx.context, {
      groupHash: 'group-household',
      rule: {
        outcome: 'allow',
        tools: ['account.sign_in'],
        vaultGroups: ['k3m9q2x7wa'],
        sources: ['owner'],
      },
      approvals: [],
      editOf: null,
    }),
  );

  const [proposed] = await ctx.readProposedRules();

  expect(proposed?.body?.sentence).toBe(
    '**Allow** `account.sign_in` when its content comes only from you and the entry sits in the vault group `household`.',
  );
});

test.each<[string, JSONObject]>([
  [
    'the retired field definitions',
    { outcome: 'allow', tools: ['test.send'], definitions: ['inbox-triage'] },
  ],
  [
    'the retired condition variable definition',
    {
      outcome: 'allow',
      tools: ['test.send'],
      cel: 'definition == "inbox-triage"',
      note: 'Triage only.',
    },
  ],
])(
  'it shows no rule on the card of a proposed rule whose sealed body holds %s, and refuses its approval',
  async (_title, rule) => {
    const ctx = await setupTest();
    const proposalID = await ctx.proposeSealedRule(rule);
    const [proposed] = await ctx.readProposedRules();
    const answered = await ctx.answer(proposalID, 'approve');

    expect([proposed?.body, answered]).toStrictEqual([
      null,
      expect.objectContaining({
        status: 'refused',
        refusal: expect.objectContaining({ reason: 'rule_gone' }),
      }),
    ]);
  },
);

test.each<[string, JSONObject]>([
  [
    'the retired field definitions',
    { outcome: 'allow', tools: ['test.send'], definitions: ['inbox-triage'], mandate: true },
  ],
  [
    'the retired condition variable definition',
    {
      outcome: 'allow',
      tools: ['test.send'],
      cel: 'definition == "inbox-triage"',
      note: 'Triage only.',
      mandate: true,
    },
  ],
])(
  'it shows no rule on the card of a mandate whose sealed rule holds %s, and refuses its approval',
  async (_title, rule) => {
    const ctx = await setupTest();
    const proposalID = await ctx.proposeSealedMandate(rule);
    const [proposed] = await ctx.readProposedRules('mandate');
    const answered = await ctx.answer(proposalID, 'approve');

    expect([proposed?.body, answered]).toStrictEqual([
      null,
      expect.objectContaining({
        status: 'refused',
        refusal: expect.objectContaining({ reason: 'rule_gone' }),
      }),
    ]);
  },
);

test('it declines a mandate whose sealed rule holds a retired name', async () => {
  const ctx = await setupTest();

  const proposalID = await ctx.proposeSealedMandate({
    outcome: 'allow',
    tools: ['test.send'],
    definitions: ['inbox-triage'],
    mandate: true,
  });

  await ctx.answer(proposalID, 'decline');

  const row = await readProposal(ctx.log.writer.db, proposalID);

  expect(row?.state).toBe('declined');
});

test('it declines a proposed rule whose sealed body holds a retired name', async () => {
  const ctx = await setupTest();

  const proposalID = await ctx.proposeSealedRule({
    outcome: 'allow',
    tools: ['test.send'],
    definitions: ['inbox-triage'],
  });

  await ctx.answer(proposalID, 'decline');

  const row = await readProposal(ctx.log.writer.db, proposalID);

  expect(row?.state).toBe('declined');
});
