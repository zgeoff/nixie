import type { ScreenRow } from '../state/read-screen-row.ts';

export interface ScreenNeeds {
  // It has to be switched on.
  readonly isOn?: true;
}

export type ScreenRefusal = { readonly kind: 'no-screen' } | { readonly kind: 'screen-off' };

// Why nothing can be done with the screen now, or null.
export function pickScreenRefusal(row: ScreenRow | null, needs: ScreenNeeds): ScreenRefusal | null {
  if (row === null) {
    return { kind: 'no-screen' };
  }

  if (needs.isOn === true && row.is_on === 0) {
    return { kind: 'screen-off' };
  }

  return null;
}
