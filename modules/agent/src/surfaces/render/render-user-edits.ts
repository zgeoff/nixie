import { toSentenceStart } from '../../words/render/to-sentence-start.ts';
import type { UserEdits } from '../../words/types.ts';

// What the user changed on the card before they approved the call, or null when they changed nothing.
// A private line is named alone.
export function renderUserEdits(edits: UserEdits, ownerName: string): string | null {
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
