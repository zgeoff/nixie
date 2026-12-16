import { expect, test } from 'bun:test';
import {
  NIXIE_TASK_OPERATIONS,
  V1_TOOL_NAMES,
  buildNixiePolicy,
  nixieAssistantEffects,
  parseRuleFiles,
  pickNixieDecision,
} from '@heynixie/nixie';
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

    // One v1 rule in force, approved by the owner, read through the candidate into the rules nixie
    // start would hold, and the operations each of three callers may then run.
    readAllowed: (rule: Readonly<Record<string, unknown>>) => {
      const picked = pickRuleCandidate(
        {
          rules: [{ rule_id: 'v1-rule', rule_hash: 'hash-v1-rule', origin: 'nixie' }],
          changes: [
            {
              change_id: 'change-v1-rule',
              rule_id: 'v1-rule',
              rule_hash: 'hash-v1-rule',
              state: 'in_force',
              changed_by: 'owner',
              reason: 'Approved for the task weekly-seed-check',
              changed_at: Date.UTC(2026, 11, 1),
            },
          ],
          versions: [
            { rule_hash: 'hash-v1-rule', rule: JSON.stringify({ id: 'v1-rule', ...rule }) },
          ],
          folderRules: [],
          historyRows: { rule_revisions: 1, snapshot_rules: 0, seeded_rules: 0, rule_fires: 0 },
        },
        new Map([['weekly-seed-check', '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6']]),
        buildRuleCandidateOptions(() => {
          // the CLI's write, which this test leaves out
        }),
      );

      const parsed =
        picked.candidate.text === null
          ? null
          : parseRuleFiles(new Map([['v1-rules.yaml', picked.candidate.text]]));

      invariant(parsed?.kind !== 'refused', 'nixie reads the candidate');

      const rules = parsed?.rules ?? [];

      const isAllowed = (
        held: typeof rules,
        operation: string,
        context: Readonly<Record<string, string>>,
      ) =>
        pickNixieDecision(held, {
          actor: { actorID: 'assistant-1', role: 'assistant' },
          nowMs: Date.UTC(2026, 11, 20),
          operation,
          input: {},
          context,
        }).kind === 'allow';

      // The operations the candidate lets run that would hold with no rule at all.
      const readCaller = (context: Readonly<Record<string, string>>) =>
        Object.keys(nixieAssistantEffects).filter(
          (operation) => isAllowed(rules, operation, context) && !isAllowed([], operation, context),
        );

      return {
        job: readCaller({ taskID: 'task-1', jobID: '6f1d2c3b-4a5e-4f60-8a71-b82c93d4e5f6' }),
        otherJob: readCaller({ taskID: 'task-2', jobID: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' }),
        conversation: readCaller({}),
      };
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

test.each(
  [
    ...Object.entries(V1_TOOL_NAMES).map(([v1Name, entry]): [string, string | null] => [
      v1Name,
      entry.kind === 'renamed' ? entry.operation : null,
    ]),
    ...Object.keys(nixieAssistantEffects).map((name): [string, string | null] => [name, name]),
  ].map(([v1Name, operation]) => [
    v1Name,
    operation !== null && operation !== 'tasks.send' && NIXIE_TASK_OPERATIONS.includes(operation)
      ? [operation]
      : [],
  ]),
)(
  "it lets a job's grant of %s run no more under the candidate than the same tool in v1",
  (v1Name, expected) => {
    const ctx = setupTest();

    expect(
      ctx.readAllowed({
        outcome: 'allow',
        tools: [v1Name],
        contexts: ['task'],
        tasks: ['weekly-seed-check'],
      }),
    ).toStrictEqual({ job: expected, otherJob: [], conversation: [] });
  },
);

test.each([
  ['every tool', { tools: ['*'] }],
  ['no tools', {}],
  ['the write effect alone', { effects: ['write'] }],
  ['the tasks.* pattern', { tools: ['tasks.*'] }],
  ['a pattern ending in send', { tools: ['*send'] }],
  ['tasks with no contexts', { tools: ['*'], contexts: undefined }],
  ['the conversation and tasks', { tools: ['*'], contexts: ['conversation', 'task'] }],
  [
    'task.message from the conversation and tasks',
    { tools: ['task.message'], contexts: ['conversation', 'task'] },
  ],
  ['the v2 name tasks.send', { tools: ['tasks.send'] }],
])(
  "it never lets a job's grant of %s send to the main thread under the candidate",
  (_shape, fields) => {
    const ctx = setupTest();

    expect(
      ctx.readAllowed({
        outcome: 'allow',
        contexts: ['task'],
        tasks: ['weekly-seed-check'],
        ...fields,
      }).job,
    ).not.toContain('tasks.send');
  },
);

test("it never lets an exception to an ask rule on every tool let a job's tasks.send past it", () => {
  const ctx = setupTest();

  expect(
    ctx.readAllowed({
      outcome: 'ask',
      tools: ['*'],
      except: [{ tasks: ['weekly-seed-check'] }],
    }).job,
  ).toStrictEqual([]);
});
