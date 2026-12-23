import { P, isMatching, match } from 'ts-pattern';
import type { ActionResult, UserEdit } from '../types.ts';
import { scrubJSON } from './scrub-json.ts';

export interface ShownEditsOptions {
  // Whether the operation may mark its words private, which a denial of it doesn't say.
  readonly mayBePrivate: boolean;
  readonly scrubText: (text: string) => string;
}

// The result with what the user changed as they approved the action, on a kind that ends or sends
// it. No record of a result keeps the edits, so a forget of the input takes them too.
export function addEdits(
  result: ActionResult,
  changes: readonly UserEdit[],
  options: ShownEditsOptions,
): ActionResult {
  if (changes.length === 0) {
    return result;
  }

  const edits = changes.map((edit) => buildShownEdit(edit, isClosed(result, options), options));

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

// One edit as a caller reads it: known secrets cut, and a private one with no value.
function buildShownEdit(
  edit: UserEdit,
  isActionClosed: boolean,
  options: ShownEditsOptions,
): UserEdit {
  const named = { path: edit.path, label: edit.label };

  if (isActionClosed || edit.isPrivate === true) {
    return { ...named, isPrivate: true };
  }

  return edit.value === undefined
    ? named
    : { ...named, value: scrubJSON(edit.value, options.scrubText) };
}

// Whether every line of the action is as private as what it returned.
function isClosed(result: ActionResult, options: ShownEditsOptions): boolean {
  return (
    isMatching({ isPrivate: true }, result) ||
    (options.mayBePrivate && !isMatching({ kind: P.union('done', 'sending', 'sent') }, result))
  );
}
