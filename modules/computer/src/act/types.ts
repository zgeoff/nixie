import type { PageRead } from '../page/types.ts';
import type { ActRefusalKind } from './act-refusal.ts';

export interface ActRefused {
  readonly kind: 'refused';
  readonly reason: ActRefusalKind;
  readonly message: string;

  // The page as it now is, for an act decided on an older one.
  readonly page: PageRead | null;
}
