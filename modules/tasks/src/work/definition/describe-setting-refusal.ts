import { match } from 'ts-pattern';
import type { SettingRefusal } from './setting-refusal.ts';

// The sentence the user reads when a task can't be given what a call asks for.
export function describeSettingRefusal(refusal: SettingRefusal): string {
  return match(refusal)
    .with({ kind: 'unknown-tools' }, () => 'The task asks for a tool that it may not use.')
    .with(
      { kind: 'memory-tools' },
      { kind: 'skill-tools' },
      { kind: 'limits-damaged' },
      (one) => one.sentence,
    )
    .with({ kind: 'over-limit' }, (one) => {
      const most = one.limit === 'turns' ? `${String(one.max)} turns` : `$${String(one.max)}`;

      return `The limit of a task is at most ${most}, so nothing was done. Ask for a lower one, or leave it out.`;
    })
    .with({ kind: 'unknown-model' }, (one) =>
      one.models.length === 0
        ? 'There is no model for tasks yet.'
        : `Pick one of the models for tasks: ${one.models.map((model) => `${model.name} (${model.about})`).join(', ')}.`,
    )
    .with(
      { kind: 'unknown-skills' },
      (one) =>
        `There is no skill named ${one.unknown.join(', ')}. ${describeAvailable(one.skills)}`,
    )
    .with(
      { kind: 'unknown-accounts' },
      (one) =>
        `There is no account ${one.unknown.join(', ')} that this task may be given. ${describeAvailable(one.accounts)}`,
    )
    .with(
      { kind: 'own-notes-need-a-trigger' },
      () => "Only a task on a trigger can write the assistant's own notes.",
    )
    .exhaustive();
}

// The assistant reads only the sentence, so the names that would do go in it.
function describeAvailable(available: readonly string[]): string {
  return available.length === 0
    ? 'There is none that a task may have.'
    : `A task may have: ${available.join(', ')}.`;
}
