import type { ActionResult } from '@heynixie/kernel';
import type { OverLimit } from '@heynixie/threads';

// What the user changed on the card before they approved the call, or null when they changed nothing.
// A private line is named alone.
export function formatUserEdits(
  result: ActionResult | OverLimit,
  ownerName: string,
): string | null {
  const edits = 'edits' in result ? (result.edits ?? []) : [];

  if (edits.length === 0) {
    return null;
  }

  const lines = edits.map((edit) =>
    edit.value === undefined
      ? `${edit.label} (private)`
      : `${edit.label}: ${JSON.stringify(edit.value)}`,
  );

  return `${ownerName} changed it before approving it, to ${lines.join(', ')}`;
}
