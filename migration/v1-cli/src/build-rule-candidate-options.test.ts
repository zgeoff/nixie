import { expect, test } from 'bun:test';
import { buildNixiePolicy, parseRuleFiles } from '@heynixie/nixie';
import { pickRuleCandidate } from '@heynixie/v1-tasks';
import type { V1RuleSource } from '@heynixie/v1-tasks';
import invariant from 'tiny-invariant';
import { buildRuleCandidateOptions } from './build-rule-candidate-options.ts';

// The four rules v1 put in force when the owner approved a job's card: allow each base task tool
// and the clock, for that job only.
function setupTest() {
  const tools = ['task.list', 'task.message', 'task.report', 'time.now'];

  const source: V1RuleSource = {
    rules: tools.map((_tool, index) => ({
      rule_id: `task-rule${String(index)}`,
      rule_hash: `hash-${String(index)}`,
      origin: 'nixie',
    })),
    changes: tools.map((_tool, index) => ({
      change_id: `change-${String(index)}`,
      rule_id: `task-rule${String(index)}`,
      rule_hash: `hash-${String(index)}`,
      state: 'in_force',
      changed_by: 'owner',
      reason: 'Approved for the task weekly-seed-check',
      changed_at: Date.UTC(2026, 11, 1),
    })),
    versions: tools.map((tool, index) => ({
      rule_hash: `hash-${String(index)}`,
      rule: JSON.stringify({
        id: `task-rule${String(index)}`,
        outcome: 'allow',
        tools: [tool],
        contexts: ['task'],
        tasks: ['weekly-seed-check'],
        destinations: ['@task'],
      }),
    })),
    folderRules: [],
    historyRows: { rule_revisions: 4, snapshot_rules: 4, seeded_rules: 0, rule_fires: 0 },
  };

  return {
    source,

    // Reads the candidate as nixie start would, into the policy start builds from it.
    readPolicy: (text: string | null) => {
      invariant(text !== null, 'a rule carries over');

      const parsed = parseRuleFiles(new Map([['v1-rules.yaml', text]]));

      invariant(parsed.kind === 'parsed', 'nixie reads the candidate');

      return buildNixiePolicy(parsed.rules);
    },
  };
}

test('it lets only the imported job read the clock under the candidate, and lets no other call of the job run', async () => {
  const ctx = setupTest();
  const jobID = '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6';
  const otherJobID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  const picked = pickRuleCandidate(
    ctx.source,
    new Map([['weekly-seed-check', jobID]]),
    buildRuleCandidateOptions(() => {
      // the CLI's write, which this test leaves out
    }),
  );

  const policy = ctx.readPolicy(picked.candidate.text);
  const actor = { actorID: 'assistant-1', role: 'assistant' } as const;
  const nowMs = Date.UTC(2026, 11, 20);
  const clock = { actor, nowMs, operation: 'time.now', input: {} };
  const jobContext = { taskID: 'task-1', jobID };

  const decisions = await Promise.all([
    policy['time.now']?.({ ...clock, context: jobContext }),
    policy['time.now']?.({ ...clock, context: { taskID: 'task-2', jobID: otherJobID } }),
    policy['time.now']?.({ ...clock, context: { taskID: 'task-3' } }),
    policy['time.now']?.({ ...clock, context: {} }),
    policy['tasks.send']?.({
      actor,
      nowMs,
      operation: 'tasks.send',
      input: { to: 'conversation', text: 'The seeds sprouted.', from: 'task-1' },
      context: jobContext,
    }),
    policy['reminders.set']?.({
      actor,
      nowMs,
      operation: 'reminders.set',
      input: { text: 'Water the seed tray.', dueAtMs: Date.UTC(2026, 11, 21) },
      context: jobContext,
    }),
  ]);

  expect(decisions).toStrictEqual([
    { kind: 'allow' },
    { kind: 'hold', reason: 'no rule allows time.now' },
    { kind: 'hold', reason: 'no rule allows time.now' },
    { kind: 'hold', reason: 'no rule allows time.now' },
    { kind: 'hold', reason: 'no rule allows tasks.send' },
    { kind: 'hold', reason: 'no rule allows reminders.set' },
  ]);
});

test('it reads the candidate with no problem and lists each rule left out, with its reason', () => {
  const ctx = setupTest();

  const picked = pickRuleCandidate(
    ctx.source,
    new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
    buildRuleCandidateOptions(() => {
      // the CLI's write, which this test leaves out
    }),
  );

  expect(picked).toMatchObject({
    refusals: [],
    candidate: {
      carried: [
        {
          id: 'task-rule3',
          attention: [
            "v2 doesn't check destinations, so this rule allows its calls whatever they name",
          ],
        },
      ],
      leftOut: [
        { id: 'task-rule0', reason: 'task.list: a v2 task never calls tasks.list' },
        { id: 'task-rule1', reason: expect.stringContaining('tasks.send') },
        { id: 'task-rule2', reason: expect.stringContaining('task.report') },
      ],
    },
  });
});
