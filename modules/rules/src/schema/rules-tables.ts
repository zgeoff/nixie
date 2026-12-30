import type { VersionsTables } from '@heynixie/versions';

interface LapseRow {
  readonly item_id: string;
  readonly version: number;
}

interface MandateRuleRow {
  readonly item_id: string;
  readonly action_id: string;
  readonly version: number;
  readonly expires_at_ms: number;
}

interface AnswerRow {
  readonly answer_id: string;
  readonly event_id: string;
  readonly choice: 'approve' | 'reject';
  readonly answered_at_ms: number;
}

interface SuggestionRow {
  readonly suggestion_id: string;
  readonly event_id: string;

  // the IDs of the kept answers it counts, as JSON
  readonly answer_ids: string;
  readonly ended: 'approved' | 'rejected' | 'expired' | 'withdrawn' | null;
  readonly ended_at_ms: number | null;
}

interface MandateRow {
  readonly mandate_id: string;
  readonly short_id: string;
  readonly action_id: string;
  readonly expires_at_ms: number;

  // the IDs of the rules it wrote, in order, as a JSON list
  readonly rule_ids: string;
  readonly ended: 'early' | 'expired' | null;
}

export type RulesTables = VersionsTables<'rules', 'rule'> & {
  readonly rules_lapses: LapseRow;
  readonly rules_mandate_rules: MandateRuleRow;
  readonly rules_answers: AnswerRow;
  readonly rules_suggestions: SuggestionRow;
  readonly rules_mandates: MandateRow;
};

export interface RulesScope {
  readonly name: 'rules';
  readonly tables: RulesTables;
  readonly subjects: 'rules.rule' | 'rules.answer' | 'rules.suggestion' | 'rules.mandate';
}
