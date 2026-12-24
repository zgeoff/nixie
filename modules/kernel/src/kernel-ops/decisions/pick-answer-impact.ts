import type { Impact } from '../../types.ts';

export interface AnsweredQuestion {
  readonly state: 'open' | 'answered' | 'withdrawn' | 'expired';
  readonly actionID: string;
}

export type AnswerImpactPlan =
  | {
      readonly kind: 'target';
      readonly actionID: string;
    }
  | { readonly kind: 'answer-only'; readonly impact: Impact };

// Rejecting, dropping or saying that a send happened settles the action and sends nothing more, and an
// answer to a closed or unknown question changes nothing at all.
export const ANSWER_ONLY_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
};

const RUNS_TARGET: ReadonlySet<string> = new Set(['approve', 'retry']);

// An answer that runs the action it is about carries that action's impact, so the limits on what the
// work may use, and the rules, judge the answer by what it lets happen.
export function pickAnswerImpact(
  question: AnsweredQuestion | null,
  choice: string,
): AnswerImpactPlan {
  if (question === null || question.state !== 'open' || !RUNS_TARGET.has(choice)) {
    return { kind: 'answer-only', impact: ANSWER_ONLY_IMPACT };
  }

  return { kind: 'target', actionID: question.actionID };
}
