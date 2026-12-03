import invariant from 'tiny-invariant';
import { parseRuleFiles } from '../rule/parse-rule-files';
import type { RuleEntry, RuleForm } from '../types';

// The rule that an answer of always allow stores, read back as the rules files hold it.
export function buildAnsweredRuleEntry(ruleID: string, form: RuleForm): RuleEntry {
  const { id: _id, ...body } = form;

  const parsed = parseRuleFiles(
    new Map([['rules/answers.yaml', JSON.stringify({ [ruleID]: body })]]),
  );

  invariant(parsed.status === 'parsed', 'the stored rule parses');

  const [entry] = parsed.rules;

  invariant(entry, 'the file holds one rule');

  return { id: entry.rule.id, revision: 1, rule: entry.rule };
}
