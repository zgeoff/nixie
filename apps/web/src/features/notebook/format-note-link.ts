import type { OutputOf } from '@heynixie/contract';

type FoundNote = Extract<OutputOf<'notebook.read'>, { kind: 'found' }>['note'];

type NoteLink = Extract<FoundNote, { state: 'active' | 'retired' }>['links'][number];

export interface ShownNoteLink {
  readonly text: string;

  // the other note, for a link the owner can follow; null for a link to an event
  readonly noteID: string | null;
}

const verbs = {
  related: 'relates to',
  cites: 'cites',
  'part-of': 'is part of',
  supersedes: 'supersedes',
  disputes: 'disputes',
} as const satisfies Record<NoteLink['type'], string>;

// One link of the note in the owner's words, seen from the note the page shows.
export function formatNoteLink(link: NoteLink, shownNoteID: string): ShownNoteLink {
  const reason = link.reason === null ? '' : `: ${link.reason}`;
  const verb = verbs[link.type];

  if (link.fromNoteID !== shownNoteID) {
    return { text: `A note ${verb} this one${reason}`, noteID: link.fromNoteID };
  }

  if (link.to.kind === 'note') {
    return { text: `This note ${verb} another note${reason}`, noteID: link.to.noteID };
  }

  return { text: `This note ${verb} a conversation event${reason}`, noteID: null };
}
