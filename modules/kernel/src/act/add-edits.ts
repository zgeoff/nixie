import { P, match } from 'ts-pattern';
import type { ActionResult, UserEdit } from '../types.ts';
import { scrubJSON } from './scrub-json.ts';

// The action stores approval edits separately from its settlement. We scrub known secrets
// before attaching the edits to the result. Delivered notices can keep their own copies
// after the user forgets the action.
export function addEdits(
  result: ActionResult,
  changes: readonly UserEdit[],
  scrubText: (text: string) => string,
): ActionResult {
  if (changes.length === 0) {
    return result;
  }

  const edits = changes.map((edit) => ({ ...edit, value: scrubJSON(edit.value, scrubText) }));

  return match(result)
    .returnType<ActionResult>()
    .with(
      { kind: P.union('done', 'refused', 'denied', 'sending', 'sent', 'failed', 'revoked') },
      (ended) => ({ ...ended, edits }),
    )
    .with(
      {
        kind: P.union(
          'rejected',
          'asked',
          'withdrawn',
          'expired',
          'invalid',
          'unreachable',
          'stopped',
          'diverged',
        ),
      },
      (other) => other,
    )
    .exhaustive();
}
