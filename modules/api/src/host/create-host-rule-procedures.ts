import type { DefinitionsContext, RuleContext, RuleInForceEntry } from '@heynixie/definitions';
import {
  pickNoteAuthor,
  readMandateAuthors,
  readPendingRuleProposals,
  readRuleVersions,
  readRulesInForce,
  writeRuleResolution,
} from '@heynixie/definitions';
import { describeCondition, renderRule } from '@heynixie/policy/rules';
import { runRuleProposalAnswer } from '../proposal/run-rule-proposal-answer';
import { buildRuleProposalEntry } from '../utils/build-rule-proposal-entry';
import { readRuleConflictEntries } from '../utils/read-rule-conflict-entries';
import { toConditionField } from '../utils/to-condition-field';
import { hostImplementer } from './host-implementer';

export function createHostRuleProcedures(
  context: RuleContext,
  readDefinitions: () => DefinitionsContext | null,
) {
  const rules = hostImplementer.rules;

  return {
    list: rules.list.handler(async () => {
      const inForce = await readRulesInForce(context.log.writer.db);
      const authors = await readMandateAuthors(context.log);

      return inForce.map((entry) => buildRuleEntry(entry, authors));
    }),

    conflicts: rules.conflicts.handler(() => readRuleConflictEntries(context.log.writer.db)),

    resolve: rules.resolve.handler(async (options) => {
      const definitions = readDefinitions();
      const buildNotStarted = options.errors.DEFINITIONS_NOT_STARTED;

      if (definitions === null) {
        throw buildNotStarted();
      }

      const resolved = await writeRuleResolution(
        {
          log: context.log,
          clock: context.clock,
          definitions: context.definitions,
          inForceSeed: definitions.inForceSeed,
          onSeeded: definitions.onSeeded,
          wakeExport: definitions.wakeExport,
        },
        options.input,
      );

      if (resolved.status === 'refused') {
        const buildNotFound = options.errors.NOT_FOUND;

        throw buildNotFound({ message: resolved.reason });
      }

      return {
        ruleID: options.input.ruleID,
        changeID: resolved.changeID,
        keep: options.input.keep,
      };
    }),

    proposals: {
      list: rules.proposals.list.handler(async () => {
        const pending = await readPendingRuleProposals(context.log.writer.db, context.clock.now());

        const hashes = pending.flatMap((entry) =>
          entry.proposal.changes.flatMap((change) => [change.before?.hash, change.after?.hash]),
        );

        const versions = await readRuleVersions(
          context.log.writer.db,
          hashes.filter((hash) => hash !== undefined),
        );

        return pending.map((entry) => buildRuleProposalEntry(entry, versions));
      }),

      approve: rules.proposals.approve.handler((options) =>
        runRuleProposalAnswer(context, { answer: 'approve', ...options.input }, options.errors),
      ),

      reject: rules.proposals.reject.handler((options) =>
        runRuleProposalAnswer(context, { answer: 'reject', ...options.input }, options.errors),
      ),
    },
  };
}

function buildRuleEntry(entry: RuleInForceEntry, authors: ReadonlyMap<string, 'you' | 'nixie'>) {
  return {
    ruleID: entry.ruleID,
    revision: entry.revision,
    ruleHash: entry.rule.hash,
    sentence: renderRule(entry.rule.rule),
    ...toConditionField(
      describeCondition(entry.rule.rule, pickNoteAuthor(entry.rule.rule, authors)),
    ),
    origin: entry.origin,
    changeID: entry.changeID,
    lastFiredAt: entry.lastFiredAt === null ? null : new Date(entry.lastFiredAt),
  };
}
