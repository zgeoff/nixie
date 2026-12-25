import type { Effect } from '@heynixie/kernel';
import { GUARDED_MODEL_EFFECT, OWN_NOTES_EFFECT } from '../constants.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { NamedModel } from '../types.ts';

// What a call does beside itself that always asks: it gives a task a model that the user marked to ask
// first, or the assistant's own notes to write. What the task had already asks nothing again.
export function pickSettingEffects(
  before: Pick<TaskDefinition, 'model' | 'ownNotes'> | null,
  after: Pick<TaskDefinition, 'model' | 'ownNotes'>,
  models: readonly NamedModel[],
): readonly Effect[] {
  const isGuarded =
    after.model !== null &&
    after.model !== before?.model &&
    models.some((model) => model.name === after.model && model.asksFirst);

  const effects: Effect[] = [];

  if (isGuarded) {
    effects.push(GUARDED_MODEL_EFFECT);
  }

  if (after.ownNotes && before?.ownNotes !== true) {
    effects.push(OWN_NOTES_EFFECT);
  }

  return effects;
}
