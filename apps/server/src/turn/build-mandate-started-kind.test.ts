import { expect, test } from 'bun:test';
import { startTestRules } from '@heynixie/api/test-utils';
import {
  readActiveMandates,
  readMandateAuthors,
  readMandateEndReason,
  readMandateList,
  runMandateEnd,
  runMandateExpiry,
  startMandateTimer,
  writeProposedRule,
  writeRuleEdit,
  writeRuntimeRule,
} from '@heynixie/definitions';
import { seedLegacyRuleProposal } from '@heynixie/definitions/test-utils';
import { readRecords, runProjectionRebuild, withWriteTransaction } from '@heynixie/log/records';
import { readProposal, runProposalLapses } from '@heynixie/proposals';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';

async function setupTest() {
  const rules = await startTestRules();

  const hourMs = 60 * 60 * 1000;

  const sendCall = {
    tool: 'test.send',
    args: { to: 'sam@example.org', body: 'Hello', account: 'work' },
    destinations: [{ value: 'sam@example.org', replyTarget: false }],
  };

  const startMandate = async (expires?: string) => {
    const proposed = await rules.proposeMandate({
      title: 'Full authority over my test sends',
      rules: [{ outcome: 'allow', tools: ['test.send'], destinations: ['sam@example.org'] }],
      ...(expires === undefined ? {} : { expires }),
    });

    invariant(proposed.status === 'proposed', 'the mandate was proposed');

    const row = await readProposal(rules.log.writer.db, proposed.proposalID);

    invariant(row, 'the proposal opened a row');

    await rules.answer(proposed.proposalID, 'approve');

    return { ...proposed, row };
  };

  const countEnded = async () => {
    const records = await readRecords(rules.log, {
      afterSequence: 0,
      kinds: ['rules.mandate_ended'],
    });

    return records.length;
  };

  return {
    ...rules,
    hourMs,
    sendCall,
    startMandate,
    countEnded,
    rebuild: () => runProjectionRebuild(rules.log),
    readSettlements: async () => {
      const settled = await readRecords(rules.log, {
        afterSequence: 0,
        kinds: ['proposals.settled'],
      });

      return settled.map((entry) => entry.record.payload['usedBy']);
    },
    readActive: () => readActiveMandates(rules.log.writer.db),
    readEndReason: (mandateID: string) => readMandateEndReason(rules.log, mandateID),
    readChangeStates: async () => {
      const found = await rules.log.writer.db
        .$extendTables<{ runtime_rules: { state: string; rule_id: string } }>()
        .selectFrom('runtime_rules')
        .select(['rule_id', 'state'])
        .orderBy('rule_id')
        .execute();

      return found;
    },
    editRule: (ruleID: string, revision: number) =>
      withWriteTransaction(rules.log.writer, (tx) =>
        writeRuleEdit(tx, rules.context, {
          ruleID,
          request: { action: 'edit', revision, destinations: ['sam@example.org'] },
        }),
      ),
    runExpiry: () => runMandateExpiry(rules.rulesContext),
    endNow: (mandateID: string) => runMandateEnd(rules.rulesContext, mandateID),
    startTimer: () =>
      startMandateTimer({
        context: rules.rulesContext,
        clock: rules.clock,
        onError: () => {},
      }),
  };
}

test('it names the mandate that an approval started on the row, the settlement and a rebuilt row', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();
  const live = await readProposal(ctx.log.writer.db, started.proposalID);
  const settlements = await ctx.readSettlements();

  await ctx.rebuild();

  const rebuilt = await readProposal(ctx.log.writer.db, started.proposalID);

  expect([live?.usedBy, settlements, rebuilt?.usedBy]).toStrictEqual([
    started.mandateID,
    [started.mandateID],
    started.mandateID,
  ]);
});

test('it proposes a mandate that ends at the next midnight in your zone by default', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.startMandate();

  expect(new Date(proposed.expires).toISOString()).toBe('2026-11-02T13:00:00.000Z');
});

test('it allows a matching call until the mandate expires and asks after', async () => {
  const ctx = await setupTest();

  await ctx.startMandate();

  const during = await ctx.decide(ctx.sendCall);

  ctx.clock.advance(5 * ctx.hourMs);

  const after = await ctx.decide(ctx.sendCall);

  expect([during.decision.outcome, after.decision.outcome]).toStrictEqual(['allow', 'ask']);
});

test('it decides a replay of a call made before the expiry as the record did', async () => {
  const ctx = await setupTest();

  await ctx.startMandate();

  const decided = await ctx.decideForReplay(ctx.sendCall);

  ctx.clock.advance(5 * ctx.hourMs);

  await ctx.runExpiry();

  const replayed = await decided.replay();

  expect([decided.outcome, replayed?.decision.outcome]).toStrictEqual(['allow', 'allow']);
});

test('it retires the rules of a mandate at once when you end it, and writes no removal', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();
  const ended = await ctx.endNow(started.mandateID);
  const after = await ctx.decide(ctx.sendCall);
  const states = await ctx.readChangeStates();

  expect({ ended, outcome: after.decision.outcome, states }).toStrictEqual({
    ended: 'ended',
    outcome: 'ask',
    states: [{ rule_id: `${started.mandateID}-1`, state: 'retired' }],
  });
});

test('it lists a started mandate with its rules, and none once it ended', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();
  const before = await ctx.readActive();

  await ctx.endNow(started.mandateID);

  const after = await ctx.readActive();

  expect({ before: before.map((mandate) => mandate.mandateID), after }).toStrictEqual({
    before: [started.mandateID],
    after: [],
  });
});

test('it writes one ended record when End now follows the timer', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();

  ctx.clock.advance(5 * ctx.hourMs);

  await ctx.runExpiry();

  const second = await ctx.endNow(started.mandateID);
  const reason = await ctx.readEndReason(started.mandateID);
  const count = await ctx.countEnded();

  expect({ second, reason, count }).toStrictEqual({
    second: 'not_active',
    reason: 'expired',
    count: 1,
  });
});

test('it writes one ended record when the timer follows End now', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();

  await ctx.endNow(started.mandateID);

  ctx.clock.advance(5 * ctx.hourMs);

  const ended = await ctx.runExpiry();
  const reason = await ctx.readEndReason(started.mandateID);
  const count = await ctx.countEnded();

  expect({ ended, reason, count }).toStrictEqual({ ended: 0, reason: 'ended', count: 1 });
});

test('it ends an overdue mandate at start', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();

  ctx.clock.advance(30 * ctx.hourMs);

  const ended = await ctx.runExpiry();
  const reason = await ctx.readEndReason(started.mandateID);

  expect({ ended, reason }).toStrictEqual({ ended: 1, reason: 'expired' });
});

test('it ends a mandate within a minute of its expiry with the timer', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();

  const timer = ctx.startTimer();

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(4 * ctx.hourMs);

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(60_000);

  await waitForCondition(async () => (await ctx.readEndReason(started.mandateID)) === 'expired');

  await timer.stop();

  const count = await ctx.countEnded();

  expect(count).toBe(1);
});

test('it refuses an expiry in the past', async () => {
  const ctx = await setupTest();

  const refused = await ctx.proposeMandate({
    title: 'Too late',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
    expires: '2026-11-01T09:00:00Z',
  });

  expect(refused).toStrictEqual({
    status: 'refused',
    reason: 'expires_past',
    now: '2026-11-02T20:00:00+11:00',
  });
});

test('it refuses an expiry more than the longest mandate ahead', async () => {
  const ctx = await setupTest();

  const refused = await ctx.proposeMandate({
    title: 'Too long',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
    expires: '2026-11-03T09:00:01Z',
  });

  expect(refused).toStrictEqual({
    status: 'refused',
    reason: 'expires_beyond_max',
    maxHours: 24,
    latestExpiry: '2026-11-03T20:00:00+11:00',
  });
});

test('it accepts the longest expiry that the setting allows', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Just in time',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
    expires: '2026-11-03T09:00:00Z',
  });

  expect(proposed.status).toBe('proposed');
});

test('it refuses an edit of a mandate rule', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();
  const edit = await ctx.editRule(`${started.mandateID}-1`, 1);

  expect(edit).toStrictEqual({ status: 'refused', code: 'NOT_ALLOWED', reason: 'mandate' });
});

test('it refuses a runtime change that is not a mandate over the ID of a mandate rule', async () => {
  const ctx = await setupTest();
  const started = await ctx.startMandate();

  const change = writeRuntimeRule(ctx.rulesContext, {
    ruleID: `${started.mandateID}-1`,
    rule: { outcome: 'deny', tools: ['test.send'] },
    changedBy: 'owner',
    reason: 'a stand-in change',
  });

  await Promise.allSettled([change]);

  expect(change).rejects.toThrow('belongs to a mandate');
});

test('it gives a mandate that lets an always-ask effect through the lifting risk class', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Install freely',
    rules: [{ outcome: 'allow', tools: ['shop.buy'], effects: ['install_package'] }],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  const row = await readProposal(ctx.log.writer.db, proposed.proposalID);

  expect([row?.riskClass, row?.deadlineAt]).toStrictEqual(['lifting', proposed.expires]);
});

test('it lapses the proposal at the mandate expiry, so a late approval starts nothing', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Briefly',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  ctx.clock.advance(5 * ctx.hourMs);

  await runProposalLapses(ctx.deps);

  const answered = await ctx.answer(proposed.proposalID, 'approve');
  const active = await ctx.readActive();

  expect({ answered: answered.status, active }).toStrictEqual({ answered: 'refused', active: [] });
});

test('it lapses a deferred mandate proposal no later than the mandate expiry', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Briefly',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  await ctx.answer(proposed.proposalID, 'defer', {
    deferUntil: ctx.clock.now() + 3 * ctx.hourMs,
  });

  const row = await readProposal(ctx.log.writer.db, proposed.proposalID);

  expect(row?.lapsesAt).toBe(proposed.expires);
});

test('it declines a mandate with no rule put in force', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Not today',
    rules: [{ outcome: 'allow', tools: ['test.send'] }],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  await ctx.answer(proposed.proposalID, 'decline');

  const states = await ctx.readChangeStates();

  expect(states).toStrictEqual([]);
});

test('it leaves another mandate and a proposed rule pending when a mandate approval seeds', async () => {
  const ctx = await setupTest();

  // A rule change proposal from before seeds applied widenings, which the approval's seed withdraws.
  await seedLegacyRuleProposal(ctx.log);

  const waiting = await ctx.proposeMandate({
    title: 'Test deletes',
    rules: [{ outcome: 'allow', tools: ['test.delete'] }],
  });

  invariant(waiting.status === 'proposed', 'the mandate was proposed');

  const proposedRule = await withWriteTransaction(ctx.log.writer, (tx) =>
    writeProposedRule(tx, ctx.context, {
      groupHash: 'group-1',
      rule: { outcome: 'allow', tools: ['test.send'], destinations: ['kim@example.org'] },
      approvals: [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()],
      editOf: null,
    }),
  );

  await ctx.startMandate();

  const rows = await Promise.all([
    readProposal(ctx.log.writer.db, waiting.proposalID),
    readProposal(ctx.log.writer.db, proposedRule.proposalID),
  ]);

  const settled = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['proposals.settled'],
  });

  const withdrawn = settled.filter((entry) => entry.record.payload['outcome'] === 'withdrawn');

  expect({ states: rows.map((row) => row?.state), withdrawn: withdrawn.length }).toStrictEqual({
    states: ['pending', 'pending'],
    withdrawn: 1,
  });
});

test('it shows on the card what each rule of a mandate will not cover in memory', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Tidy my memory today',
    rules: [
      { outcome: 'allow', tools: ['memory.edit', 'memory.retire', 'memory.pin'] },
      { outcome: 'allow', tools: ['test.send'] },
    ],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  const row = await readProposal(ctx.log.writer.db, proposed.proposalID);

  const handler = ctx.deps.handlers.get('rule_change');

  invariant(row, 'the proposal opened a row');
  invariant(handler, 'the server wires the rule change handler');

  const bodies = await handler.readBodies(ctx.log.writer.db, [row]);

  const fields = bodies.get(row.id)?.fields ?? {};

  expect(Object.keys(fields)).toStrictEqual([
    'title',
    'ends',
    'rule 1',
    'rule 2',
    'rule 1 will not cover',
  ]);

  expect(fields['rule 1 will not cover']).toBe(
    'a new fact; a new self-note; a self-note text edit; a self-note label edit; a move of an item into self; a re-file of items into self; a write from a photo',
  );
});

test('it refuses a mandate whose rule holds a condition that fails the check', async () => {
  const ctx = await setupTest();

  const refused = await ctx.proposeMandate({
    title: 'Mail in the working day',
    rules: [{ outcome: 'allow', tools: ['test.send'], cel: 'args.to.endsWith("x")' }],
  });

  expect(refused).toStrictEqual({
    status: 'refused',
    reason: 'invalid_condition',
    faults: ['rules.1.cel: condition_note_missing: a rule with a condition needs a note'],
  });
});

test('it shows the note as nixie wrote it, and the condition in words, on the card of a mandate it proposed', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate(
    {
      title: 'Mail in the working day',
      rules: [
        {
          outcome: 'allow',
          tools: ['test.send'],
          cel: 'now.getHours("Europe/London") < 17',
          note: 'Only before the end of the working day.',
        },
      ],
    },
    'nixie',
  );

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  const row = await readProposal(ctx.log.writer.db, proposed.proposalID);

  const handler = ctx.deps.handlers.get('rule_change');

  invariant(row, 'the proposal opened a row');
  invariant(handler, 'the server wires the rule change handler');

  const bodies = await handler.readBodies(ctx.log.writer.db, [row]);

  expect(bodies.get(row.id)?.ruleConditions).toStrictEqual([
    {
      rule: 0,
      note: 'Only before the end of the working day.',
      noteBy: 'nixie',
      words: 'the hour in Europe/London is before 17',
      source: 'now.getHours("Europe/London") < 17',
    },
  ]);
});

test('it matches a call inside the condition of a mandate rule and asks outside it', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Small sends',
    rules: [
      {
        outcome: 'allow',
        tools: ['test.send'],
        destinations: ['sam@example.org'],
        cel: 'args.account == "work"',
        note: 'Work mail only.',
      },
    ],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  await ctx.answer(proposed.proposalID, 'approve');

  const work = await ctx.decide(ctx.sendCall);

  const other = await ctx.decide({
    ...ctx.sendCall,
    args: { ...ctx.sendCall.args, account: 'home' },
  });

  expect([work.decision.outcome, other.decision.outcome]).toStrictEqual(['allow', 'ask']);
});

test.each([
  ['you', 'owner'],
  ['nixie', 'nixie'],
] as const)(
  'it labels the note of a started mandate as the note of %s when %s proposed it',
  async (noteBy, proposedBy) => {
    const ctx = await setupTest();

    const proposed = await ctx.proposeMandate(
      {
        title: 'Mail in the working day',
        rules: [
          { outcome: 'allow', tools: ['test.read'] },
          {
            outcome: 'allow',
            tools: ['test.send'],
            cel: 'args.account == "work"',
            note: 'Work mail only.',
          },
        ],
      },
      proposedBy,
    );

    invariant(proposed.status === 'proposed', 'the mandate was proposed');

    const row = await readProposal(ctx.log.writer.db, proposed.proposalID);

    const handler = ctx.deps.handlers.get('rule_change');

    invariant(row, 'the proposal opened a row');
    invariant(handler, 'the server wires the rule change handler');

    const bodies = await handler.readBodies(ctx.log.writer.db, [row]);

    await ctx.answer(proposed.proposalID, 'approve');

    const authors = await readMandateAuthors(ctx.log);
    const active = await readActiveMandates(ctx.log.writer.db, authors);
    const listed = await readMandateList(ctx.log, ctx.clock.now());

    expect({
      card: bodies
        .get(row.id)
        ?.ruleConditions?.map((condition) => [condition.rule, condition.noteBy]),
      active: active.flatMap((mandate) => mandate.rules.map((rule) => rule.condition?.noteBy)),
      listed: listed.flatMap((mandate) => mandate.conditions.map((condition) => condition.noteBy)),
    }).toStrictEqual({
      card: [[1, noteBy]],
      active: [undefined, noteBy],
      listed: [noteBy],
    });
  },
);
