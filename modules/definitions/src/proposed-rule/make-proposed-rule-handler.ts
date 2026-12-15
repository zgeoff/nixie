import { createShortID } from '@heynixie/db/database';
import type { LogRecord } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Rule, RuleGroupNames } from '@heynixie/policy/rules';
import { isTemporaryTarget, parseSealedRule, ruleGroupNames } from '@heynixie/policy/rules';
import type {
  ApplyOutcome,
  ApplyRun,
  ProposalAnswerInput,
  ProposalBody,
  ProposalKindHandler,
  SharedProposal,
} from '@heynixie/proposals';
import { buildDiscardedOutcome } from '@heynixie/proposals';
import type { Transaction } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import type { RuleContext } from '../runtime/write-runtime-rule';
import type { DefinitionsTables } from '../types';
import { readProposalRecords } from '../utils/read-proposal-records';
import { toConditionFields } from '../utils/to-condition-fields';
import { describeProposedRule } from './describe-proposed-rule';
import { ruleAnsweredCodec } from './rule-answered-codec';
import { ruleProposedCodec } from './rule-proposed-codec';
import type { SuggestedRuleSettings } from './suggested-rule-settings';
import { dayMs } from './suggested-rule-settings';

export interface ProposedRuleHandlerDeps extends RuleContext {
  readonly settings: SuggestedRuleSettings;
}

export function makeProposedRuleHandler(deps: ProposedRuleHandlerDeps): ProposalKindHandler {
  return {
    family: 'rule_change',
    lapseIntervalMs: (config) => config.lapseDays.rule_change * dayMs,
    ownsTransaction: false,
    readBodies: async (db, rows) => {
      const records = await readProposalRecords(deps.log, db, rows);
      const answeredAt = await readAnsweredAt(db, records.values());
      const groupNames = await ruleGroupNames.read(db);

      return new Map(
        rows.map((row) => [
          row.id,
          toBody(records.get(row.createdSequence), answeredAt, groupNames, row),
        ]),
      );
    },
    readHashes: (_db, row) => Promise.resolve({ action: row.actionHash, rule: null }),
    approve: (run, row, answer) => writeApproval(deps, run, row, answer),
    discard: (_run, row, outcome) => Promise.resolve(buildDiscardedOutcome(row, outcome)),
  };
}

async function readAnsweredAt(
  db: Parameters<ProposalKindHandler['readBodies']>[0],
  records: Iterable<LogRecord>,
): Promise<ReadonlyMap<string, number>> {
  const approvals = [...records].flatMap((record) =>
    record.kind === ruleProposedCodec.kind
      ? ruleProposedCodec.decode(record.payload).approvals
      : [],
  );

  if (approvals.length === 0) {
    return new Map();
  }

  const rows = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('suggested_rule_answers')
    .select(['proposal_id', 'answered_at'])
    .where('proposal_id', 'in', approvals)
    .execute();

  return new Map(rows.map((row) => [row.proposal_id, row.answered_at]));
}

function toBody(
  record: LogRecord | undefined,
  answeredAt: ReadonlyMap<string, number>,
  groupNames: RuleGroupNames,
  row: SharedProposal,
): ProposalBody | null {
  const rule = record === undefined ? null : findSealedRule(record, row);

  if (record === undefined || rule === null) {
    return null;
  }

  const proposed = ruleProposedCodec.decode(record.payload);
  const facts = describeProposedRule(rule, groupNames);

  const days = proposed.approvals
    .map((proposalID) => answeredAt.get(proposalID))
    .filter((time) => time !== undefined)
    .toSorted((left, right) => left - right)
    .map((time) => formatDay(time));

  return {
    sentence: facts.sentence,
    fields: {
      covers: `${proposed.approvals.length} approvals${days.length === 0 ? '' : `: ${days.join(', ')}`}`,
      group: formatGroup(rule),
    },
    ruleSentence: null,
    ...toConditionFields([rule], 'you'),
    approveLabel: 'Allow this rule',
    rule,
  };
}

const erasableSchema = z.object({ rule: z.unknown() });

// The proposed rule of a record whose sealed fields are readable, or null for an erased record or
// a rule this release no longer reads.
function findSealedRule(record: LogRecord, row: SharedProposal): Omit<Rule, 'id'> | null {
  if (record.erasable.status !== 'readable') {
    return null;
  }

  const rule = parseSealedRule(erasableSchema.parse(record.erasable.fields).rule);
  const isOpen = row.state === 'pending' || row.state === 'deferred';

  if (
    isOpen &&
    rule?.tools?.some(isTemporaryTarget) === true &&
    ruleProposedCodec.decode(record.payload).editOf === null
  ) {
    return null;
  }

  return rule;
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

function formatDay(time: number): string {
  return dayFormat.format(new Date(time));
}

function formatGroup(rule: Omit<Rule, 'id'>): string {
  const tool = rule.tools?.[0] ?? 'a call';

  return rule.destinations === undefined ? tool : `${tool} to ${rule.destinations.join(', ')}`;
}

async function writeApproval(
  deps: ProposedRuleHandlerDeps,
  run: ApplyRun,
  row: SharedProposal,
  answer: ProposalAnswerInput,
): Promise<ApplyOutcome> {
  const tx = run.tx;

  invariant(tx, 'a proposed rule answers in the transaction that the core opens');

  const records = await readProposalRecords(deps.log, tx, [row]);

  const record = records.get(row.createdSequence);

  invariant(record, 'a proposed rule has its record');

  const rule = findSealedRule(record, row);

  if (rule === null) {
    return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'rule_gone' } };
  }

  const groupHash = await readGroupHash(tx, row.id);

  const ruleID = `proposed-${createShortID().toLowerCase()}`;

  await writeRuntimeRuleInTransaction(tx, deps, {
    ruleID,
    rule,
    changedBy: 'owner',
    reason: `proposed after ${deps.settings.approvals} approvals`,
  });

  await writeRecordsInTransaction(tx, deps.log, [
    {
      kind: ruleAnsweredCodec.kind,
      definitions: deps.definitions(),
      payload: ruleAnsweredCodec.encode({
        proposalID: row.id,
        groupHash,
        answer: 'approved',
        identityID: answer.identityID,
        ruleID,
      }),
    },
  ]);

  return {
    status: 'done',
    result: { proposalID: row.id, state: 'approved', rule: { id: ruleID, revision: 1 } },
    usedBy: ruleID,
    detail: null,
    otherStakes: [],
    afterCommit: async () => {
      await deps.runInForceSeed();
    },
  };
}

async function readGroupHash(tx: Transaction<unknown>, proposalID: string): Promise<string> {
  const group = await tx
    .$extendTables<DefinitionsTables>()
    .selectFrom('suggested_rule_groups')
    .select('group_hash')
    .where('proposal_id', '=', proposalID)
    .executeTakeFirst();

  invariant(group, 'an open proposed rule belongs to its group');

  return group.group_hash;
}
