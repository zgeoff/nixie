import { P, match } from 'ts-pattern';
import type { NoteRefusal } from './note-refusals.ts';

// The user and the model both read it, so it says what to do next and never a note's words.
export function describeNoteRefusal(refusal: NoteRefusal): string {
  return match(refusal)
    .with({ kind: 'not-found' }, () => 'There is no note with that ID.')
    .with(
      { kind: 'damaged' },
      () => "The note can't be read, so nothing changed. It can still be forgotten.",
    )
    .with({ kind: 'unchanged' }, () => 'The note says that already, so nothing changed.')
    .with(
      { kind: 'body-and-changes' },
      () => 'Nothing changed. Pass a whole new body on its own, or changes and append without it.',
    )
    .with(
      { kind: 'version-required' },
      () => 'Nothing changed. Pass the version you read. Only an append alone may leave it out.',
    )
    .with(
      { kind: 'stale' },
      (stale) =>
        `The note is now at version ${String(stale.version)}, so nothing changed. Read it again first.`,
    )
    .with(
      { kind: 'is-checklist' },
      () =>
        'The note is a checklist, so nothing changed. Use notebook_edit_checklist on its items.',
    )
    .with(
      { kind: 'not-checklist' },
      () => 'The note is a text and no checklist, so nothing changed. Use notebook_edit.',
    )
    .with(
      { kind: 'no-item' },
      (missing) => `The checklist has no item ${String(missing.item)}, so nothing changed.`,
    )
    .with(
      { kind: 'no-match', change: P.number },
      (missed) =>
        `Change ${String(missed.change + 1)} finds its text nowhere in the note, so nothing changed.`,
    )
    .with(
      { kind: 'many-matches' },
      (many) =>
        `Change ${String(many.change + 1)} finds its text ${String(many.count)} times, so nothing changed. Give more of the text around it, or set all.`,
    )
    .with(
      { kind: 'too-long' },
      (long) =>
        `The note would be longer than ${String(long.maxChars)} characters, so nothing changed. Continue in a new note linked part-of.`,
    )
    .with(
      { kind: 'retired' },
      () => 'The note is retired, so it takes no new date to retire. Restore it first.',
    )
    .with(
      { kind: 'full' },
      (full) =>
        `The notebook holds ${String(full.maxNotes)} notes and takes no more. Forget one you no longer need. A retired note counts too.`,
    )
    .with(
      { kind: 'no-version' },
      (missing) => `The note has no such version. It is at version ${String(missing.version)}.`,
    )
    .with(
      { kind: 'no-match', parts: P.number },
      (missed) => `The text is nowhere in the note, which has ${formatParts(missed.parts)}.`,
    )
    .with({ kind: 'no-part' }, (missing) => `The note has only ${formatParts(missing.parts)}.`)
    .with(
      { kind: 'no-target' },
      () => 'There is no record with that ID to link to, or it was forgotten.',
    )
    .with({ kind: 'self-link' }, () => "A note can't link to itself.")
    .with(
      { kind: 'wrong-target' },
      () =>
        'That link type takes another target: part-of takes a note, and supersedes and disputes take a note or a memory.',
    )
    .with({ kind: 'reason-required' }, () => 'A related link needs a reason.')
    .with({ kind: 'loop' }, () => "A note can't be part of itself through other notes.")
    .with({ kind: 'not-private' }, () => 'The note is not private, so its page shows its text.')
    .exhaustive();
}

function formatParts(parts: number): string {
  return parts === 1 ? '1 part' : `${String(parts)} parts`;
}
