import type { ReadNote } from './types.ts';

type AskedNote = Pick<
  ReadNote,
  | 'title'
  | 'version'
  | 'newestVersion'
  | 'versionCount'
  | 'linkCount'
  | 'linkedFromCount'
  | 'isPrivate'
>;

// What a forget of the note takes. For a note whose title the page doesn't show, the question gives
// neither a title nor a count.
export function formatForgetQuestion(note: AskedNote | null): string {
  if (note === null) {
    return 'Forget this note for good? It goes with all its versions and links.';
  }

  const versions = formatCount(note.versionCount, 'version');
  const links = formatCount(note.linkCount ?? 0, 'link');
  const question = `Forget “${note.title}” for good? It goes with its ${versions} and its ${links}.`;

  const older =
    note.version === note.newestVersion
      ? ''
      : ` You are looking at version ${String(note.version)}, and every version goes.`;

  // The page lists the notes that link to a note, but not to a private one.
  const linkedFrom = note.linkedFromCount ?? 0;

  const staying =
    note.isPrivate && linkedFrom > 0
      ? ` ${formatCount(linkedFrom, 'link')} from other notes ${linkedFrom === 1 ? 'stays and reads' : 'stay and read'} as gone.`
      : '';

  return `${question}${older}${staying}`;
}

function formatCount(count: number, noun: string): string {
  return `${String(count)} ${count === 1 ? noun : `${noun}s`}`;
}
