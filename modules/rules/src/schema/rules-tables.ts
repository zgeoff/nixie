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

interface TaskRuleRow {
  readonly event_id: string;
  readonly item_id: string;
  readonly task_type: string;
  readonly task_id: string;

  // the approved card's action
  readonly action_id: string;

  // taken-out: this version only took the card's change out of the rule again
  readonly change: 'added' | 'excepted' | 'taken-out';
  readonly version: number;

  // how many except blocks the card added at the end of the rule
  readonly blocks: number;

  // 1 when you had changed another of its blocks by the time of a trim
  readonly leaves_some: 0 | 1;
}

interface GrantOfferRow {
  readonly offer_id: string;
  readonly subject_type: string;
  readonly subject_id: string;

  // What led to the offer and the fingerprints of any restored tools and places, as JSON.
  readonly cause: string;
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
  readonly rules_task_rules: TaskRuleRow;
  readonly rules_grant_offers: GrantOfferRow;
  readonly rules_answers: AnswerRow;
  readonly rules_suggestions: SuggestionRow;
  readonly rules_mandates: MandateRow;
};

export interface RulesScope {
  readonly name: 'rules';
  readonly tables: RulesTables;
  readonly subjects:
    | 'rules.rule'
    | 'rules.answer'
    | 'rules.suggestion'
    | 'rules.mandate'
    | 'rules.grant-offer';
}
