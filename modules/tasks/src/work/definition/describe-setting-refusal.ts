import { match } from 'ts-pattern';
import type { SettingRefusal } from './setting-refusal.ts';

// The sentence the user reads when a task can't be given what a call asks for.
export function describeSettingRefusal(refusal: SettingRefusal): string {
  return match(refusal)
    .with({ kind: 'unknown-tools' }, () => 'The task asks for a tool that it may not use.')
    .with({ kind: 'over-limit' }, (one) => {
      const most = one.limit === 'turns' ? `${String(one.max)} turns` : `$${String(one.max)}`;

      return `The limit of a task is at most ${most}, so nothing was done. Ask for a lower one, or leave it out.`;
    })
    .with({ kind: 'limits-damaged' }, (one) => one.sentence)
    .with({ kind: 'unknown-model' }, (one) =>
      one.models.length === 0
        ? 'There is no model for tasks yet.'
        : `Pick one of the models for tasks: ${one.models.map((model) => model.name).join(', ')}.`,
    )
    .with({ kind: 'unknown-skills' }, (one) => `There is no skill named ${one.unknown.join(', ')}.`)
    .with(
      { kind: 'unknown-accounts' },
      (one) => `There is no account ${one.unknown.join(', ')} that this task may be given.`,
    )
    .with(
      { kind: 'own-notes-need-a-trigger' },
      () => "Only a task on a trigger can write the assistant's own notes.",
    )
    .with(
      { kind: 'unknown-uses' },
      (one) => `The task doesn't get ${one.unknown.join(', ')}, so nothing there can be capped.`,
    )
    .with(
      { kind: 'tools-not-named' },
      () => 'A task that starts later or goes on has to name its tools.',
    )
    .with(
      { kind: 'places-not-named' },
      (one) =>
        `The task has to name the places that ${one.tools.map((entry) => entry.tool).join(' and ')} may send to.`,
    )
    .exhaustive();
}
