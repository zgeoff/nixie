import type { Log, LogRecord } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Rule, RuleGroupNames } from '@heynixie/policy/rules';
import { hasRetiredEffect, renderRule, ruleGroupNames, toRuleForm } from '@heynixie/policy/rules';
import type {
  ApplyOutcome,
  ApplyRun,
  ProposalAnswerInput,
  ProposalBody,
  ProposalKindHandler,
  SharedProposal,
} from '@heynixie/proposals';
import { buildDiscardedOutcome } from '@heynixie/proposals';
import { readDefinitionPinnedHashes } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { readRulesInForce } from '../rule/read-rules-in-force';
import type { SeedResult } from '../rule/run-seed';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import type { InForceSeedOptions } from '../seed/run-in-force-seed';
import { runInForceSeedInTransaction } from '../seed/run-in-force-seed';
import type { DefinitionsTables } from '../types';
import { buildRuleHash } from '../utils/build-rule-hash';
import { readProposalRecords } from '../utils/read-proposal-records';
import type { SealedTaskRules } from './find-sealed-task-rules';
import { findSealedTaskRules } from './find-sealed-task-rules';
import { readAuthorityHash } from './read-authority-hash';
import { readTaskRulesContext } from './read-task-rules-context';
import { taskRulesAnsweredCodec } from './task-rules-answered-codec';
import { taskRulesProposedCodec } from './task-rules-proposed-codec';

export interface TaskRulesSeed {
  readonly inForceSeed: InForceSeedOptions;

  // takes the result of the seed that a change runs in its own transaction, after it commits
  readonly onSeeded: (result: SeedResult) => void;
}

export interface TaskRulesContext {
  readonly log: Log;

  // null until the definitions start
  readonly readSeed: () => TaskRulesSeed | null;
}

const dayMs = 24 * 60 * 60 * 1000;

// A job's rule changes: the card shows the job and each change as a rule sentence, and an approval
// writes the changes as runtime rule changes and seeds them in its own transaction.
export function makeTaskRulesHandler(context: TaskRulesContext): ProposalKindHandler {
  return {
    family: 'rule_change',
    lapseIntervalMs: (config) => config.lapseDays.rule_change * dayMs,
    ownsTransaction: false,
    readBodies: async (db, rows) => {
      const records = await readProposalRecords(context.log, db, rows);
      const groupNames = await ruleGroupNames.read(db);

      return new Map(
        rows.map((row) => [row.id, toBody(records.get(row.createdSequence), groupNames)]),
      );
    },
    readHashes: (_db, row) => Promise.resolve({ action: row.actionHash, rule: null }),
    approve: (run, row, answer) => writeApproval(context, run, row, answer),
    discard: (_run, row, outcome) => Promise.resolve(buildDiscardedOutcome(row, outcome)),
  };
}

const reasonWords = {
  ask_rule: 'an ask rule that reads the call can still ask',
  narrow_allow: 'only an allow rule that reads the call covers it',
  granting_tool: 'it can do more under an exact allow, so nixie never excepts it',
} as const;

function toBody(record: LogRecord | undefined, groupNames: RuleGroupNames): ProposalBody | null {
  const sealed = record === undefined ? null : findSealedTaskRules(record);

  if (sealed === null) {
    return null;
  }

  const task = sealed.body.task;

  const sentences = sealed.changes.flatMap((change) =>
    change.after === null ? [] : [renderRule(change.after, groupNames)],
  );

  const asks = sealed.body.mayStillAsk;

  return {
    sentence: `Let the job ${task.name} run without asking. ${sentences.join(' ')}`,
    fields: {
      job: task.name,
      tools: task.tools.map((tool) => `${tool.name} (${formatEffects(tool.effects)})`).join('; '),
      ...(task.connections.length === 0
        ? {}
        : {
            connections: task.connections
              .map((connection) => `${connection.tool}: ${connection.account}`)
              .join('; '),
          }),
      ...Object.fromEntries(sentences.map((sentence, index) => [`rule ${index + 1}`, sentence])),
      ...(asks.length === 0
        ? {}
        : {
            'may still ask': asks
              .map((ask) => `${ask.tool}: ${reasonWords[ask.reason]}`)
              .join('; '),
          }),
    },
    ruleSentence: null,
    approveLabel: 'Let the job run without asking',
  };
}

function formatEffects(effects: readonly string[]): string {
  return effects.length === 0 ? 'no effect' : effects.join(', ');
}

async function writeApproval(
  context: TaskRulesContext,
  run: ApplyRun,
  row: SharedProposal,
  answer: ProposalAnswerInput,
): Promise<ApplyOutcome> {
  const tx = run.tx;

  invariant(tx, "a job's rule changes answer in the transaction that the core opens");

  const records = await readProposalRecords(context.log, tx, [row]);

  const record = records.get(row.createdSequence);

  invariant(record, "a job's rule changes have their record");

  const proposed = taskRulesProposedCodec.decode(record.payload);
  const sealed = findSealedTaskRules(record);
  const seeding = context.readSeed();

  if (
    sealed === null ||
    sealed.body.task.tools.some((tool) => tool.effects.includes('note')) ||
    sealed.changes.some((change) => change.after !== null && hasRetiredEffect(change.after))
  ) {
    return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'rule_gone' } };
  }

  if (seeding === null) {
    return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'not_started' } };
  }

  // a rule edit commits before its own seed runs, so seed first and compare with what it put in force
  const before = await runInForceSeedInTransaction(tx, seeding.inForceSeed);

  if (before.status === 'refused') {
    throw before.error;
  }

  if (!(await probeBaseCurrent(tx, sealed))) {
    return {
      status: 'refused',
      refusal: {
        error: 'CONFLICT',
        current: { actionHash: `${row.actionHash}:moved`, ruleHash: null },
      },
    };
  }

  const ruleContext = await readTaskRulesContext(tx, context.log);

  const changeIDs = new Map<string, string>();

  for (const change of sealed.changes) {
    const after = change.after === null ? null : toRuleBody(change.after);

    const changeID = await writeRuntimeRuleInTransaction(tx, ruleContext, {
      ruleID: change.ruleID,
      rule: after,
      changedBy: 'owner',
      reason: `Approved for the task ${sealed.body.task.id}`,
    });

    changeIDs.set(change.ruleID, changeID);
  }

  const seed = await runInForceSeedInTransaction(tx, seeding.inForceSeed);

  if (seed.status === 'refused') {
    throw seed.error;
  }

  const written = await readWritten(tx, sealed, changeIDs);

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: taskRulesAnsweredCodec.kind,
      definitions: ruleContext.definitions(),
      payload: taskRulesAnsweredCodec.encode({
        proposalID: row.id,
        taskID: proposed.taskID,
        authorityHash: proposed.authorityHash,
        ...(answer.identityID === undefined ? {} : { identityID: answer.identityID }),
        written,
      }),
    },
  ]);

  return {
    status: 'done',
    result: { proposalID: row.id, state: 'approved' },
    usedBy: null,
    detail: null,
    otherStakes: [],
    afterCommit: () => {
      seeding.onSeeded(seed);

      return Promise.resolve();
    },
  };
}

// The base of the body is the rules and the job in force: each changed rule as the body holds it,
// no rule under an ID the body adds, and the job's authority, both in force and as each task run
// that may still open pins it, as the body holds it.
async function probeBaseCurrent(
  tx: Transaction<unknown>,
  sealed: SealedTaskRules,
): Promise<boolean> {
  const entries = await readRulesInForce(tx);

  const rules = new Map(entries.map((entry) => [entry.ruleID, entry.rule.hash]));

  const isRulesCurrent = sealed.changes.every((change) => {
    const held = rules.get(change.ruleID) ?? null;

    return change.before === null
      ? held === null
      : held === buildRuleHash(toRuleForm(change.before));
  });

  if (!isRulesCurrent) {
    return false;
  }

  const taskID = sealed.body.task.id;

  const inForce = await readDefinitionsInForce(tx);

  const hash = inForce?.tasks.find((task) => task.id === taskID)?.hash ?? null;

  const pinned = await readDefinitionPinnedHashes(tx, taskID);

  for (const definitionHash of [hash, ...pinned]) {
    const authority = definitionHash === null ? null : await readAuthorityHash(tx, definitionHash);

    if (authority !== sealed.body.task.authorityHash) {
      return false;
    }
  }

  return true;
}

function toRuleBody(rule: Rule): Omit<Rule, 'id'> {
  const { id: _id, ...body } = rule;

  return body;
}

type TaskRuleWritten = Parameters<typeof taskRulesAnsweredCodec.encode>[0]['written'][number];

async function readWritten(
  tx: Transaction<unknown>,
  sealed: SealedTaskRules,
  changeIDs: ReadonlyMap<string, string>,
): Promise<TaskRuleWritten[]> {
  const rows = await tx
    .$extendTables<DefinitionsTables>()
    .selectFrom('rules')
    .select(['rule_id', 'revision', 'rule_hash'])
    .where(
      'rule_id',
      'in',
      sealed.changes.map((change) => change.ruleID),
    )
    .execute();

  const current = new Map(rows.map((entry) => [entry.rule_id, entry]));

  return sealed.changes.map((change) => {
    const held = current.get(change.ruleID);
    const changeID = changeIDs.get(change.ruleID);

    invariant(
      typeof held?.rule_hash === 'string' && held.rule_hash !== '',
      `the approved rule ${change.ruleID} is in force after its seed`,
    );

    invariant(
      changeID !== undefined && changeID !== '',
      `the approved rule ${change.ruleID} has its change`,
    );

    return {
      ruleID: change.ruleID,
      hash: held.rule_hash,
      changeID,
      revision: held.revision,
      change: change.before === null ? 'allow_added' : 'except_added',
    };
  });
}
