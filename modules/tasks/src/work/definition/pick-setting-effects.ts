import type { Effect } from '@heynixie/kernel';
import { OWN_NOTES_EFFECT } from '../constants.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';

// What a call does beside itself that always asks: it gives a task the assistant's own notes to write. A
// task that had them already asks nothing again.
export function pickSettingEffects(
  before: Pick<TaskDefinition, 'ownNotes'> | null,
  after: Pick<TaskDefinition, 'ownNotes'>,
): readonly Effect[] {
  return after.ownNotes && before?.ownNotes !== true ? [OWN_NOTES_EFFECT] : [];
}
