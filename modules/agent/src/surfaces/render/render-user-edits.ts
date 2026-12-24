import type { ActionResult } from '@heynixie/kernel';
import { toSentenceStart } from '../../words/render/to-sentence-start.ts';

type UserEdits = NonNullable<Extract<ActionResult, { readonly kind: 'done' }>['edits']>;

// What the user changed on the card before they approved the call, or null when they changed nothing.
// A private line is named alone.
export function renderUserEdits(result: ActionResult, ownerName: string): string | null {
  const edits: UserEdits = 'edits' in result ? (result.edits ?? []) : [];

  if (edits.length === 0) {
    return null;
  }

  const lines = edits.map((edit) =>
    edit.value === undefined
      ? `- ${edit.label}: changed, and the new words are private`
      : `- ${edit.label}: ${JSON.stringify(edit.value)}`,
  );

  return [
    `${toSentenceStart(ownerName)} changed this call before approving it. The new values are:`,
    ...lines,
  ].join('\n');
}
