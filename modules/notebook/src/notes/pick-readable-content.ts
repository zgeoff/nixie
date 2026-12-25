import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import type { NoteContent } from '../types.ts';
import { parseNoteContent } from './parse-note-content.ts';

// Search holds no text for a note whose version can't be read, because an older version's words
// would find a note that nobody can open.
export function pickReadableContent(eventKind: string, payload: JsonObject): NoteContent | null {
  try {
    return parseNoteContent(eventKind, payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
