import { match } from 'ts-pattern';
import type { EditRefusal } from '../schema/constants.ts';

// Why an edit that waits on a card can't land any more, in words for the user. The refusal's own words
// tell the assistant what to do next.
export function describeLostEdit(refusal: EditRefusal): string {
  return match(refusal)
    .with({ kind: 'stale' }, () => 'That text changed after this was suggested.')
    .with({ kind: 'unchanged' }, () => 'The text says that already.')
    .with({ kind: 'no-match' }, () => 'The text no longer has the words to find.')
    .with(
      { kind: 'many-matches' },
      (failed) => `The text now has the words to find ${String(failed.count)} times.`,
    )
    .with({ kind: 'too-long' }, () => 'The text would pass 1,048,576 characters.')
    .with({ kind: 'issues' }, (failed) =>
      failed.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n'),
    )
    .with({ kind: 'damaged' }, (failed) => `The stored text would not open (${failed.detail}).`)
    .exhaustive();
}
