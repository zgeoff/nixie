import type { VersionsTables } from '@heynixie/versions';

interface LapseRow {
  readonly item_id: string;
  readonly version: number;
  readonly at_ms: number;
}

interface MandateRuleRow {
  readonly item_id: string;
  readonly action_id: string;
  readonly version: number;
  readonly expires_at_ms: number;
}

export type RulesTables = VersionsTables<'rules', 'rule'> & {
  readonly rules_lapses: LapseRow;
  readonly rules_mandate_rules: MandateRuleRow;
};

export interface RulesScope {
  readonly name: 'rules';
  readonly tables: RulesTables;
  readonly subjects: 'rules.rule';
}
