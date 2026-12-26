import type { ActRefusalKind } from './act-refusal.ts';

export interface ActRefused {
  readonly kind: 'refused';
  readonly reason: ActRefusalKind;
  readonly message: string;
}
