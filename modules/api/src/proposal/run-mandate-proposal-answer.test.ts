import { expect, test } from 'bun:test';
import {
  readActiveMandates,
  readDefinitionsInForce,
  readSnapshotPolicy,
} from '@heynixie/definitions';
import { readScenarioRunner } from '@heynixie/policy/test-utils';
import invariant from 'tiny-invariant';
import { startTestRules } from '../test-utils';
import { runMandateProposalAnswer } from './run-mandate-proposal-answer';

async function setupTest() {
  const rules = await startTestRules();

  return {
    ...rules,
    approveHeld: () => runMandateProposalAnswer(rules.context, rules.runInForceSeed),
    readActive: () => readActiveMandates(rules.log.writer.db),
  };
}

test('it approves a mandate proposal that waits for a passkey on the page, and the mandate starts', async () => {
  const ctx = await setupTest();

  const proposed = await ctx.proposeMandate({
    title: 'Sends with a condition',
    rules: [
      {
        outcome: 'allow',
        tools: ['test.send'],
        cel: 'args.account == "work"',
        note: 'Work mail only.',
      },
    ],
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  const answers = await ctx.approveHeld();
  const active = await ctx.readActive();

  expect([answers, active.map((mandate) => mandate.mandateID)]).toStrictEqual([
    { approved: 1, refused: [] },
    [proposed.mandateID],
  ]);
});

test('it approves nothing when no mandate proposal waits', async () => {
  const ctx = await setupTest();
  const answers = await ctx.approveHeld();

  expect(answers).toStrictEqual({ approved: 0, refused: [] });
});

test('it allows each invite while an approved day mandate lasts, and asks again once it ends', async () => {
  const ctx = await setupTest();

  const hour = 3_600_000;
  const endsAt = ctx.clock.now() + 10 * hour;

  const proposed = await ctx.proposeMandate({
    title: 'Calendar invites today',
    rules: [
      {
        outcome: 'allow',
        tools: ['calendar.invite'],
        destinations: ['new2@example.net', 'new3@example.net'],
      },
    ],
    expires: new Date(endsAt).toISOString(),
  });

  invariant(proposed.status === 'proposed', 'the mandate was proposed');

  const readInvites = async () => {
    const inForce = await readDefinitionsInForce(ctx.log.writer.db);

    invariant(inForce, 'the seed put definitions in force');

    const snapshot = await readSnapshotPolicy(ctx.log.writer.db, inForce.snapshotHash);

    const scenario = readScenarioRunner({ extraRules: snapshot.rules });

    const task = {
      tool: 'calendar.invite',
      context: 'task',
      sources: ['task', 'outside'],
    } as const;

    return scenario.runAll([
      { ...task, args: { attendees: ['new2@example.net'] }, at: endsAt - 8 * hour },
      { ...task, args: { attendees: ['new3@example.net'] }, at: endsAt - 7 * hour },
      { ...task, args: { attendees: ['new3@example.net'] }, at: endsAt + hour },
    ]);
  };

  const beforeApproval = await readInvites();

  await ctx.approveHeld();

  const afterApproval = await readInvites();

  expect([beforeApproval, afterApproval]).toStrictEqual([
    Array.from({ length: 3 }, () => 'calendar.invite: ask at stage 5 (outside_steering)'),
    [
      'calendar.invite: allow at stage 7',
      'calendar.invite: allow at stage 7',
      'calendar.invite: ask at stage 5 (outside_steering)',
    ],
  ]);
});
