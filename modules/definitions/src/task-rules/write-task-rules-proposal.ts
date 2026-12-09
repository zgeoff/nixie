import { createShortID } from '@heynixie/db/database';
import type { Log } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Rule, TaskRuleChange } from '@heynixie/policy/rules';
import { collectTaskRuleChanges, toRuleForm } from '@heynixie/policy/rules';
import { buildProposeDeps, defaultProposalConfig, proposeInTransaction } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { readRulesInForce } from '../rule/read-rules-in-force';
import { readSnapshotToolEffects } from '../seed/read-snapshot-tool-effects';
import { readDefinitionVersion } from '../task/read-definition-version';
import type { DefinitionVersion, DefinitionsTables } from '../types';
import { buildSHA256 } from '../utils/build-sha256';
import { isLiftingRule } from '../utils/is-lifting-rule';
import { toCanonicalJSON } from '../utils/to-canonical-json';
import type { TaskRulesSeed } from './make-task-rules-handler';
import { makeTaskRulesHandler } from './make-task-rules-handler';
import { readAuthorityHash } from './read-authority-hash';
import { readTaskRulesContext } from './read-task-rules-context';
import type { TaskRulesBody } from './task-rules-body-schema';
import { taskRulesBodySchema } from './task-rules-body-schema';
import { taskRulesProposedCodec } from './task-rules-proposed-codec';

export interface TaskRulesProposalContext extends TaskRulesSeed {
  readonly log: Log;

  // the tools a task run of the version gets, its memory and skills included; without it, the
  // tools its list names
  readonly collectTaskTools?: ((version: DefinitionVersion) => readonly string[]) | undefined;
}

export interface TaskRulesProposalRequest {
  readonly definitionHash: string;

  // the account of each connection, by its short ID
  readonly accounts: ReadonlyMap<string, string>;
}

const dayMs = 24 * 60 * 60 * 1000;

// Proposes, in the caller's transaction and after its seed, the rule changes that let the version's
// task run without asking, as one rule change proposal. Opens none when no change is missing.
// Returns the proposal's short ID, or null.
export async function writeTaskRulesProposal(
  tx: Transaction<unknown>,
  context: TaskRulesProposalContext,
  request: TaskRulesProposalRequest,
): Promise<string | null> {
  const inForce = await readDefinitionsInForce(tx);
  const version = await readDefinitionVersion(tx, request.definitionHash);
  const authorityHash = await readAuthorityHash(tx, request.definitionHash);

  invariant(
    inForce && version && typeof authorityHash === 'string' && authorityHash !== '',
    'a proposal follows the version it put in force',
  );

  const effects = await readSnapshotToolEffects(tx, inForce.snapshotHash);

  const names = context.collectTaskTools?.(version) ?? version.tools;
  const tools = names.map((name) => ({ name, effects: effects.get(name) ?? [] }));

  const rules = await readRulesInForce(tx);

  const now = context.log.writer.clock.now();

  const found = collectTaskRuleChanges({
    rules: rules.map((entry) => entry.rule.rule),
    task: version.definitionID,
    tools,
    at: now,
  });

  if (found.changes.length === 0) {
    return null;
  }

  const changes = [];

  for (const change of found.changes) {
    const drawn = await readDrawnChange(tx, change);

    changes.push(drawn);
  }

  const isLifting = changes.some((change) => change.after !== null && isLiftingRule(change.after));

  const body: TaskRulesBody = taskRulesBodySchema.parse({
    task: {
      id: version.definitionID,
      name: version.name,
      authorityHash,
      tools: tools.map((tool) => ({ name: tool.name, effects: [...tool.effects] })),
      connections: Object.entries(version.connections).flatMap(([tool, shortIDs]) =>
        shortIDs.map((shortID) => ({ tool, account: request.accounts.get(shortID) ?? shortID })),
      ),
    },
    changes: changes.map((change) => ({
      ruleID: change.ruleID,
      before: change.before === null ? null : toRuleForm(change.before),
      after: change.after === null ? null : toRuleForm(change.after),
    })),
    mayStillAsk: [...found.mayStillAsk],
    riskClass: isLifting ? 'lifting' : 'always_ask',
  });

  const proposalHash = buildSHA256(toCanonicalJSON(body));

  const proposalContext = await readTaskRulesContext(tx, context.log);

  const handler = makeTaskRulesHandler({ log: context.log, readSeed: () => context });
  const deps = buildProposeDeps({ ...proposalContext, handler });

  const proposed = await proposeInTransaction(deps, tx, {
    family: 'rule_change',
    kind: 'internal_change',
    cause: 'task_rules',
    riskClass: body.riskClass,
    actionHash: proposalHash,
    ruleHash: null,
    thread: 'conversation',
    taskID: null,
    deadlineAt: null,
    sameThing: buildTaskRulesKey(version.definitionID),
    intervalMs: defaultProposalConfig.lapseDays.rule_change * dayMs,
  });

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: taskRulesProposedCodec.kind,
      definitions: proposalContext.definitions(),
      payload: taskRulesProposedCodec.encode({
        proposalID: proposed.proposalID,
        shortID: proposed.shortID,
        taskID: version.definitionID,
        proposalHash,
        authorityHash,
        riskClass: body.riskClass,
      }),
      erasable: { body },
    },
  ]);

  return proposed.shortID;
}

// The "same thing" key of a job's open card, so a new proposal for the job withdraws the old one.
export function buildTaskRulesKey(definitionID: string): string {
  return `task_rules:${definitionID}`;
}

interface DrawnChange {
  readonly ruleID: string;
  readonly before: Rule | null;
  readonly after: Rule | null;
}

// An added allow rule takes a new ID that no rule in the store holds, so it never supersedes one.
async function readDrawnChange(
  tx: Transaction<unknown>,
  change: TaskRuleChange,
): Promise<DrawnChange> {
  if (change.ruleID !== null) {
    return { ruleID: change.ruleID, before: change.before, after: change.after };
  }

  for (;;) {
    const ruleID = `task-${createShortID().toLowerCase()}`;

    if (!(await probeRuleIDHeld(tx, ruleID))) {
      return { ruleID, before: null, after: { ...change.after, id: ruleID } };
    }
  }
}

async function probeRuleIDHeld(tx: Transaction<unknown>, ruleID: string): Promise<boolean> {
  const tables = tx.$extendTables<DefinitionsTables>();

  const current = await tables
    .selectFrom('rules')
    .select('rule_id')
    .where('rule_id', '=', ruleID)
    .executeTakeFirst();

  const repo = await tables
    .selectFrom('definition_rules')
    .select('rule_hash')
    .where('rule_id', '=', ruleID)
    .executeTakeFirst();

  return current !== undefined || repo !== undefined;
}
