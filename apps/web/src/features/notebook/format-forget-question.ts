import type { ReadNote } from './types.ts';

type AskedNote = Pick<
  ReadNote,
  'title' | 'version' | 'newestVersion' | 'versionCount' | 'linkCount'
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

  return `${question}${older}`;
}

function formatCount(count: number, noun: string): string {
  return `${String(count)} ${count === 1 ? noun : `${noun}s`}`;
}
