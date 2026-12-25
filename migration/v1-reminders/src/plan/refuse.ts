import type { Refusal } from '../types.ts';

export interface Refused {
  readonly kind: 'refused';
  readonly refusal: Refusal;
}

export function refuse(code: string, detail: string): Refused {
  return { kind: 'refused', refusal: { code, detail } };
}
