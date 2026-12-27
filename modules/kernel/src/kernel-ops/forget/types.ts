import type { SubjectRef } from '../../core-tier/types.ts';

export interface ForgetResult {
  readonly erasedEvents: number;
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
