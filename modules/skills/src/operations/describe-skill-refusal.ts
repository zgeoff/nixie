import { match } from 'ts-pattern';
import { MAX_FILE_BYTES } from '../definitions/constants.ts';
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
    .with(
      { kind: 'no-match' },
      (missed) =>
        `The text of change ${String(missed.change + 1)} is not in the file, so nothing was written. Copy the text to find exactly as you read it.`,
    )
    .with(
      { kind: 'many-matches' },
      (many) =>
        `The text of change ${String(many.change + 1)} is in the file ${String(many.count)} times, so nothing was written. Give more of the text around it, or set all to true.`,
    )
    .with(
      { kind: 'too-long' },
      () =>
        `The edit makes the file longer than ${MAX_FILE_BYTES.toLocaleString('en-US')} characters, so nothing was written.`,
    )
    .exhaustive();
}
