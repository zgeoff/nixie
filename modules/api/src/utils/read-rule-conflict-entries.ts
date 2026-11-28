import type { StoredRule } from '@heynixie/definitions';
import { readRuleConflicts } from '@heynixie/definitions';
import { describeCondition, renderRule } from '@heynixie/policy';
import type { Kysely } from 'kysely';
import { toConditionField } from './to-condition-field';

// Each conflict with the versions of both sides, for the host and the device procedures alike. The
// reads share one transaction, so a seed that commits between them can't leave a rule row that names
// a version the read never saw.
export async function readRuleConflictEntries(db: Kysely<unknown>) {
  const conflicts = await db.transaction().execute((tx) => readRuleConflicts(tx));

  return conflicts.map((change) => ({
    ruleID: change.ruleID,
    changeID: change.changeID,
    nixie: toRuleVersion(change.rule),
    repo: toRuleVersion(change.beneath),
    base: toRuleVersion(change.base),
    changedBy: change.changedBy,
    reason: change.reason,
    changedAt: new Date(change.changedAt),
  }));
}

function toRuleVersion(stored: StoredRule | null) {
  return stored === null
    ? null
    : {
        ruleHash: stored.hash,
        sentence: renderRule(stored.rule),
        ...toConditionField(describeCondition(stored.rule, 'you')),
      };
}
