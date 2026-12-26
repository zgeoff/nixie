import type { SubjectRef } from '../core-tier/types.ts';

export interface ForgetRequest {
  readonly subject: SubjectRef;
}
