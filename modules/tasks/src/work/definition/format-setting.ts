import { match } from 'ts-pattern';
import { toAccountNames } from '../choice/to-account-names.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskAccount } from '../types.ts';
import type { ChangedField } from './types.ts';

export type SettingField = Exclude<ChangedField, 'brief' | 'when'>;

// What a card shows of one part that a task is given.
export function formatSetting(
  definition: TaskDefinition,
  field: SettingField,
  accounts: readonly TaskAccount[],
): string {
  return match(field)
    .with('actions', () =>
      formatNames(
        definition.actions?.map((action) => action.name),
        'Everything a task may use',
      ),
    )
    .with('places', () => formatNames(definition.places, 'None'))
    .with('persona', () => formatFlag(definition.context.persona))
    .with('memory', () => formatFlag(definition.context.memory))
    .with('turns', () => String(definition.limits.turns ?? 'The default'))
    .with('dollars', () => String(definition.limits.dollars ?? 'The default'))
    .with('uses', () =>
      formatNames(
        Object.entries(definition.limits.uses).map(
          ([operation, most]) => `${operation}: ${String(most)}`,
        ),
        'None',
      ),
    )
    .with('report', () =>
      match(definition.report)
        .with('wake', () => 'Wakes the assistant')
        .with('next-turn', () => "Waits for the assistant's next turn")
        .with('none', () => 'Stays with the task')
        .exhaustive(),
    )
    .with('model', () => definition.model ?? 'The usual one')
    .with('skills', () => formatNames(definition.skills ?? undefined, 'Every skill'))
    .with('accounts', () => formatNames(toAccountNames(definition.accounts, accounts), 'None'))
    .with('ownNotes', () => formatFlag(definition.ownNotes))
    .exhaustive();
}

function formatNames(names: readonly string[] | undefined, whole: string): string {
  if (names === undefined) {
    return whole;
  }

  return names.length === 0 ? 'None' : names.join(', ');
}

function formatFlag(isOn: boolean): string {
  return isOn ? 'Yes' : 'No';
}
