import { match } from 'ts-pattern';
import type { EditRefusal } from '../schema/constants.ts';

// Why an edit was not written, with what to do next.
export function describeEditRefusal(refusal: EditRefusal): string {
  return match(refusal)
    .with(
      { kind: 'stale' },
      () =>
        'That text changed after the version you read, so nothing was written. Read it again with instructions_read before you change it.',
    )
    .with({ kind: 'unchanged' }, () => 'The text says that already, so nothing was written.')
    .with(
      { kind: 'no-match' },
      (failed) =>
        `changes[${String(failed.change)}] looks for words that the text doesn't have, so nothing was written. Read it again with instructions_read.`,
    )
    .with(
      { kind: 'many-matches' },
      (failed) =>
        `changes[${String(failed.change)}] matches ${String(failed.count)} times, so nothing was written. Add more of the text around it to find, or set all.`,
    )
    .with({ kind: 'too-long' }, () => 'The text would pass 1,048,576 characters. Make it shorter.')
    .with({ kind: 'issues' }, (failed) =>
      [
        'Nothing was written.',
        ...failed.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      ].join('\n'),
    )
    .with(
      { kind: 'hidden-character' },
      (failed) =>
        `The words hold the character ${failed.codePoint}, which shows as nothing or turns the text around, so nothing was written. Write them without it.`,
    )
    .with(
      { kind: 'damaged' },
      (failed) => `The stored text would not open (${failed.detail}), so nothing was written.`,
    )
    .exhaustive();
}
