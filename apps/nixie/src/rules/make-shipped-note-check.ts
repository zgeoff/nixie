import type { RuleInput } from '@heynixie/rules';

// The writer records who supplied the note, so edits can keep its author.
export function makeShippedNoteCheck(
  starterRules: readonly Pick<RuleInput, 'note'>[],
): (note: string) => boolean {
  const notes = new Set(starterRules.map((rule) => rule.note));

  return (note) => notes.has(note);
}
