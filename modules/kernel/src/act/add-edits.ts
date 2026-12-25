import { P, match } from 'ts-pattern';
import type { ActionResult, UserEdit } from '../types.ts';
import { scrubJSON } from './scrub-json.ts';

// The result with what the user changed as they approved the action, known secrets cut, on a kind
// that ends or sends it. No record of a result keeps the edits, so a forget of the input takes them
// too.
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
