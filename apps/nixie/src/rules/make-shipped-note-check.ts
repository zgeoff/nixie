import type { RuleBody } from '@heynixie/rules';

// Starter notes that nixie shipped and then reworded or dropped before a rule's version named its
// note's writer. The list is complete: a rule written since then names nixie, however a release
// words its note.
const PAST_NOTES: readonly string[] = [
  "An action that can't be undone always asks, except signing a device in and issuing a code from the host.",
  "Cancelling a reminder never asks, though it can't be undone.",
  'Linking and retiring a note never asks.',
  'Linking, retiring and forgetting a note never asks.',
  'Reading inside nixie never asks.',
  "Signing every device out never asks, because only nixie's own machine can ask for it, and nobody may be left to answer.",
  'Starting, steering and scheduling a task never asks. What the task does meets the rules itself.',
  "Stopping a task from a command on nixie's own machine never asks, because it may run when no browser can sign in.",
];

// Makes the check of whether nixie shipped a rule's note: in a starter rule, or in a rule that a
// one-time import brings over.
export function makeShippedNoteCheck(
  starterRules: readonly Pick<RuleBody, 'note'>[],
  isImportedNote: (note: string) => boolean = () => false,
): (note: string) => boolean {
  const notes = new Set([...PAST_NOTES, ...starterRules.map((rule) => rule.note)]);

  return (note) => notes.has(note) || isImportedNote(note);
}
