import type { UserEdits } from '@heynixie/agent';

// What the user changed on the card before they approved the call, or null when they changed nothing.
export function formatUserEdits(edits: UserEdits, ownerName: string): string | null {
  if (edits.length === 0) {
    return null;
  }

  const lines = edits.map((edit) => `${edit.label}: ${JSON.stringify(edit.value)}`);

  return `${ownerName} changed it before approving it, to ${lines.join(', ')}`;
}
