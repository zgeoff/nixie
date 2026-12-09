import type { LogRecord } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import type { Rule, RuleGroupNames } from '@heynixie/policy/rules';
import { renderRule, ruleGroupNames } from '@heynixie/policy/rules';
import type {
  ApplyOutcome,
  ApplyRun,
  ProposalAnswerInput,
  ProposalBody,
  ProposalKindHandler,
  SharedProposal,
} from '@heynixie/proposals';
import { buildDiscardedOutcome } from '@heynixie/proposals';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { RuleContext } from '../runtime/write-runtime-rule';
import { writeRuntimeRuleInTransaction } from '../runtime/write-runtime-rule';
import { buildMemorySuggestedRuleFields } from '../utils/build-memory-suggested-rule-fields';
import { readProposalRecords } from '../utils/read-proposal-records';
import { toConditionFields } from '../utils/to-condition-fields';
import { findSealedMandateRules } from './find-sealed-mandate-rules';
import { mandateProposedCodec } from './mandate-proposed-codec';
import { mandateStartedCodec } from './mandate-started-codec';

// The mandate's proposal lapses at its end, so an approval never starts a mandate that is over.
export function makeMandateHandler(context: RuleContext): ProposalKindHandler {
  return {
    family: 'rule_change',
    lapseIntervalMs: () => null,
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

function toBody(record: LogRecord | undefined, groupNames: RuleGroupNames): ProposalBody | null {
  const sealed = record === undefined ? null : findSealedMandate(record);

  if (record === undefined || sealed === null) {
    return null;
  }

  const proposed = mandateProposedCodec.decode(record.payload);
  const rules = sealed.rules;
  const sentences = rules.map((rule) => renderRule(rule, groupNames));
  const noteBy = proposed.proposedBy === 'nixie' ? 'nixie' : 'you';

  return {
    sentence: sentences.join(' '),
    fields: {
      title: sealed.title,
      ends: new Date(proposed.expires).toISOString(),
      ...Object.fromEntries(sentences.map((sentence, index) => [`rule ${index + 1}`, sentence])),
      ...buildMemorySuggestedRuleFields(rules),
    },
    ruleSentence: null,
    ...toConditionFields(rules, noteBy),
    approveLabel: 'Start the mandate',
  };
}

const erasableSchema = z.object({ title: z.string(), rules: z.array(z.unknown()) });

// The title and rules of a mandate record whose sealed fields are readable, or null for an erased
// record or one with a rule this release no longer reads.
function findSealedMandate(
  record: LogRecord,
): { readonly title: string; readonly rules: readonly Rule[] } | null {
  if (record.erasable.status !== 'readable') {
    return null;
  }

  const erasable = erasableSchema.parse(record.erasable.fields);
  const rules = findSealedMandateRules(erasable.rules);

  return rules === null ? null : { title: erasable.title, rules };
}

async function writeApproval(
  context: RuleContext,
  run: ApplyRun,
  row: SharedProposal,
  answer: ProposalAnswerInput,
): Promise<ApplyOutcome> {
  const tx = run.tx;

  invariant(tx, 'a mandate answers in the transaction that the core opens');

  const records = await readProposalRecords(context.log, tx, [row]);

  const record = records.get(row.createdSequence);

  invariant(record, 'a mandate has its record');

  const proposed = mandateProposedCodec.decode(record.payload);
  const sealed = findSealedMandate(record);

  if (sealed === null) {
    return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'rule_gone' } };
  }

  if (proposed.expires <= context.clock.now()) {
    return { status: 'refused', refusal: { error: 'NOT_ALLOWED', reason: 'expired' } };
  }

  const changeIDs: string[] = [];

  for (const { id, ...rule } of sealed.rules) {
    const changeID = await writeRuntimeRuleInTransaction(tx, context, {
      ruleID: id,
      rule,
      changedBy: 'owner',
      reason: `mandate ${proposed.mandateID}`,
    });

    changeIDs.push(changeID);
  }

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: mandateStartedCodec.kind,
      definitions: context.definitions(),
      payload: mandateStartedCodec.encode({
        mandateID: proposed.mandateID,
        proposalID: row.id,
        changeIDs,
        expires: proposed.expires,
        identityID: answer.identityID,
      }),
    },
  ]);

  return {
    status: 'done',
    result: { proposalID: row.id, state: 'approved' },
    usedBy: proposed.mandateID,
    detail: null,
    otherStakes: [],
    afterCommit: async () => {
      await context.runInForceSeed();
    },
  };
}
