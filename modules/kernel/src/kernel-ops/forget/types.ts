import type { SubjectRef } from '../../core-tier/types.ts';

export interface ForgetResult {
  readonly erasedEvents: number;
  readonly erasedResults: number;
  readonly withdrawnQuestions: number;
  readonly abandonedSends: number;

  // A damaged record hid what it links to, so something that quotes the subject may stay.
  readonly mayLeaveQuotes?: true;
}

export type ForgetRefusal =
  | {
      readonly code: 'unknown-subject' | 'kept-by-nixie';
      readonly subject: SubjectRef;
    }
  | {
      readonly code: 'never-forgotten';
      readonly subject: SubjectRef;

      // The feature that can end the subject.
      readonly endedBy: string;
    };
