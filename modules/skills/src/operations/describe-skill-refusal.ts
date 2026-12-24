import { match } from 'ts-pattern';
import type { EditRefusal } from '../schema/constants.ts';

// Why a skill was not written, with what to do next.
export function describeSkillRefusal(refusal: EditRefusal): string {
  return match(refusal)
    .with({ kind: 'unchanged' }, () => 'The skill says that already, so nothing was written.')
    .with(
      { kind: 'stale', version: null },
      () =>
        'There is no skill with that name, so nothing was written. Leave out version to write a new one.',
    )
    .with(
      { kind: 'stale' },
      (stale) =>
        `${stale.name} is now at version ${String(stale.version)}, so nothing was written. Read it again before you change it.`,
    )
    .with({ kind: 'not-listed' }, () => 'No skill on your list has that name.')
    .with({ kind: 'refused' }, (refused) => refused.problems.join('\n'))
    .exhaustive();
}
