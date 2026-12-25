import type { ChangedField } from '../definition/types.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';

interface FieldsChange {
  readonly fields: readonly ChangedField[];

  // Each of the fields as it will be. What it holds of the others is old.
  readonly definition: TaskDefinition;
}

// What a task has once a change that waited applies: the parts that change, and all else as it is now,
// because other changes may have come meanwhile.
export function pickMergedDefinition(now: TaskDefinition, change: FieldsChange): TaskDefinition {
  const fields = new Set(change.fields);

  const later = change.definition;
  const from = (field: ChangedField): TaskDefinition => (fields.has(field) ? later : now);

  return {
    actions: from('actions').actions,
    places: from('places').places,
    context: {
      persona: from('persona').context.persona,
      memory: from('memory').context.memory,
    },
    limits: {
      turns: from('turns').limits.turns,
      dollars: from('dollars').limits.dollars,
      uses: from('uses').limits.uses,
    },
    report: from('report').report,
    model: from('model').model,
    skills: from('skills').skills,
    accounts: from('accounts').accounts,
    ownNotes: from('ownNotes').ownNotes,
    onlyUses: fields.has('actions') || fields.has('accounts') ? later.onlyUses : now.onlyUses,
    startsOn: from('when').startsOn,
  };
}
