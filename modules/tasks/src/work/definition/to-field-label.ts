import { SETTING_LABELS } from './constants.ts';
import type { ChangedField } from './types.ts';

// The part of a task that a change alters, as a card or a list names it.
export function toFieldLabel(field: ChangedField): string {
  if (field === 'brief') {
    return 'Brief';
  }

  return field === 'when' ? 'Starts on' : SETTING_LABELS[field];
}
