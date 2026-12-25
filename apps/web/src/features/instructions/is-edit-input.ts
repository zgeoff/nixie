import type { InputOf } from '@heynixie/contract';
import { pickField } from '../../system/utils/pick-field.ts';

// Whether the value is the input of an edit. The value comes from an action that nixie holds, so this
// checks only the two fields each edit has.
export function isEditInput(value: unknown): value is InputOf<'instructions.edit'> {
  const version = pickField(value, 'version');

  return (
    typeof pickField(value, 'prompt') === 'string' &&
    (version === null || typeof version === 'number')
  );
}
