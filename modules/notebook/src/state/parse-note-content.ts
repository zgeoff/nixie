import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { noteContentSchema } from '../notes/notebook-notes.ts';
import type { NoteContent, VersionKind } from '../types.ts';

const storedVersion = z.object({ body: noteContentSchema });

// The content of a written or edited version, from its sealed payload. It throws
// UnreadableEventError for one that doesn't fit, so a version that doesn't say whether it is
// private is never read as public.
export function parseNoteContent(kind: VersionKind, payload: JsonObject): NoteContent {
  return parseStored(kind, storedVersion, payload).body;
}
