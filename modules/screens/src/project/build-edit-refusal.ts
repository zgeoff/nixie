import type { EditRefusal, RefusedEdit } from './types.ts';

export function buildEditRefusal(refusal: EditRefusal): RefusedEdit {
  return { kind: 'refused', refusal };
}
