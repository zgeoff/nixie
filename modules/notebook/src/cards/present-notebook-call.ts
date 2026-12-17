import type { CallCard, CallResult } from '@heynixie/core';
import { match } from 'ts-pattern';
import { parseEditNoteInput } from '../inputs/parse-edit-note-input.ts';
import { parseForgetNoteInput } from '../inputs/parse-forget-note-input.ts';
import { parseNoteIDInput } from '../inputs/parse-note-id-input.ts';
import { parseWriteNoteInput } from '../inputs/parse-write-note-input.ts';
import type { EditNoteInput, NoteIDInput, NoteView, ReadNoteOutput } from '../types.ts';

// Reads a note as the owner, who reads a private note as missing.
export type ReadNoteAsOwner = (
  operation: 'notebook.read',
  input: NoteIDInput,
) => Promise<CallResult<ReadNoteOutput>>;

// A card for a held notebook call. A private note's title, body and tags stay off the card, as
// they stay out of every other answer the owner gets; null for a call no card describes.
export function presentNotebookCall(
  operation: string,
  input: unknown,
  readNote: ReadNoteAsOwner,
): Promise<CallCard | null> {
  return match(operation)
    .returnType<Promise<CallCard | null>>()
    .with('notebook.write', () => Promise.resolve(presentWrite(input)))
    .with('notebook.edit', () => presentEdit(input, readNote))
    .with('notebook.retire', () => presentRetire(input, readNote))
    .with('notebook.forget', () => presentForget(input, readNote))
    .otherwise(() => Promise.resolve(null));
}

function presentWrite(input: unknown): CallCard | null {
  const parsed = parseWriteNoteInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const note = parsed.input;

  if (note.isPrivate) {
    return {
      sentence: 'Write a private note',
      fields: [],
      approveLabel: 'Write note',
      drawnFrom: '',
    };
  }

  return {
    sentence: 'Write a note',
    fields: [
      { label: 'Title', value: note.title },
      { label: 'Text', value: note.body },
      ...listTags(note.tags),
    ],
    approveLabel: 'Write note',
    drawnFrom: '',
  };
}

function listTags(tags: readonly string[]) {
  return tags.length === 0 ? [] : [{ label: 'Tags', value: tags.join(', ') }];
}

const UNSEEN = "a note you can't read: it is private, or gone";

async function presentEdit(input: unknown, readNote: ReadNoteAsOwner): Promise<CallCard | null> {
  const parsed = parseEditNoteInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const current = await readVisibleNote(readNote, parsed.input.noteID);

  return current === null
    ? { sentence: `Change ${UNSEEN}`, fields: [], approveLabel: 'Change note', drawnFrom: 'unseen' }
    : buildEditCard(current, parsed.input);
}

async function readVisibleNote(
  readNote: ReadNoteAsOwner,
  noteID: string,
): Promise<NoteView | null> {
  const read = await readNote('notebook.read', { noteID });

  if (
    read.kind !== 'done' ||
    read.value.kind !== 'found' ||
    read.value.note.state === 'forgotten'
  ) {
    return null;
  }

  return read.value.note;
}

// An edit that makes the note private shows only that, since its new words go into a private version.
function buildEditCard(current: NoteView, edit: EditNoteInput): CallCard {
  const sentence = `Change the note “${current.title}”`;

  if (edit.isPrivate === true) {
    return {
      sentence: `${sentence} and make it private`,
      fields: [],
      approveLabel: 'Change note',
      drawnFrom: describeVersion(current),
    };
  }

  const fields = [
    ...(edit.title === undefined ? [] : [{ label: 'New title', value: edit.title }]),
    ...(edit.body === undefined ? [] : [{ label: 'New text', value: edit.body }]),
    ...(edit.tags === undefined ? [] : listTags(edit.tags)),
  ];

  return { sentence, fields, approveLabel: 'Change note', drawnFrom: describeVersion(current) };
}

function describeVersion(note: NoteView): string {
  return `${note.state} at version ${note.version}`;
}

async function presentRetire(input: unknown, readNote: ReadNoteAsOwner): Promise<CallCard | null> {
  const parsed = parseNoteIDInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const current = await readVisibleNote(readNote, parsed.input.noteID);

  return current === null
    ? { sentence: `Retire ${UNSEEN}`, fields: [], approveLabel: 'Retire note', drawnFrom: 'unseen' }
    : {
        sentence: `Retire the note “${current.title}”`,
        fields: [],
        approveLabel: 'Retire note',
        drawnFrom: describeVersion(current),
      };
}

// A forget erases the version the asker read. When the note has moved on since, the card says so,
// and the forget itself is refused as stale.
async function presentForget(input: unknown, readNote: ReadNoteAsOwner): Promise<CallCard | null> {
  const parsed = parseForgetNoteInput(input);

  if (parsed.kind === 'invalid') {
    return null;
  }

  const current = await readVisibleNote(readNote, parsed.input.noteID);

  if (current === null) {
    return {
      sentence: `Forget ${UNSEEN}`,
      fields: [],
      approveLabel: 'Forget note',
      drawnFrom: 'unseen',
    };
  }

  const readVersion = parsed.input.version;
  const hasMoved = readVersion !== current.version;

  return {
    sentence: hasMoved
      ? `Forget the note “${current.title}”, which changed after it was read; approving changes nothing`
      : `Forget the note “${current.title}” and every version of it`,
    fields: [
      { label: 'Read at version', value: String(readVersion) },
      ...(hasMoved ? [{ label: 'Now at version', value: String(current.version) }] : []),
    ],
    approveLabel: 'Forget note',
    drawnFrom: describeVersion(current),
    ...(hasMoved ? { canApprove: false } : {}),
  };
}
