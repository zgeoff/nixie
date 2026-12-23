import type { Answerer, CheckAgain, Claim } from '../kernel-parts.ts';
import type { Answer, Description, Issue, QuestionState } from '../types.ts';
import type { AnswerStep } from './decisions/pick-answer-step.ts';

export interface QuestionsTables {
  readonly kernel_questions: {
    question_id: string;
    short_id: string;
    action_id: string;
    reason: 'ruling' | 'unknown-send';
    reason_json: string;
    send_id: string | null;
    choices_json: string;
    description_version: string | null;
    state: QuestionState<string>['kind'];
    raised_at_ms: number;

    // When the question was last put to the user, which its time to answer counts from.
    asked_at_ms: number;
    expires_at_ms: number | null;
    expiry_source: 'operation' | 'policy' | null;
    answered_by: string | null;
    answered_presence_json: string | null;
    choice: string | null;
    withdrawn_by_json: string | null;
    closed_at_ms: number | null;
    raised_event_id: string;

    // The subjects the held action uses, as JSON, or null when it named none.
    uses: string | null;

    // The operation's own deadline, or null when it set none.
    deadline_ms: number | null;

    // When the user put the question off until, and the event that kept the note beside it.
    later_until_ms: number | null;
    later_event_id: string | null;

    // When a client first showed the question's card.
    seen_at_ms: number | null;
  };
}

export type QuestionRow = QuestionsTables['kernel_questions'];

// Whether an answer was given now, by who may have been signed out since the policy let them answer, or
// held and given again once its work goes on.
export type GivenWhen =
  | { readonly kind: 'now'; readonly checkAgain: CheckAgain }
  | { readonly kind: 'held'; readonly atMs: number };

export interface ClaimInput {
  readonly answer: Answer;
  readonly answerer: Answerer;

  // The input the action runs with, recorded on the answer when the answer carries edits.
  readonly input: unknown;

  // When a held answer was given; null for an answer given now.
  readonly heldAtMs: number | null;
}

export type ClosedState = Extract<Claim, { kind: 'closed' }>['state'];

type RouteStep = Extract<
  AnswerStep,
  {
    kind: 'approve-action' | 'reject-action' | 'later' | 'attempt' | 'unknown-send';
  }
>;

export type WriterClaim =
  | { readonly kind: 'claimed'; readonly step: RouteStep; readonly row: QuestionRow }
  | { readonly kind: 'closed'; readonly state: ClosedState; readonly row: QuestionRow }
  | { readonly kind: 'stale'; readonly current: Description }
  | { readonly kind: 'invalid'; readonly issues: readonly Issue[] }
  | { readonly kind: 'unknown' };

// What the event that raised a question still holds of its sealed payload.
export type RaisedText =
  | {
      readonly kind: 'present';
      readonly reasonJSON: string | undefined;
      readonly descriptionJSON: string | undefined;
    }
  | { readonly kind: 'erased' }
  | { readonly kind: 'unreadable' };
