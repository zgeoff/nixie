import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { NoteContent } from '../types.ts';
import { noteContentSchema } from './notebook-notes.ts';

const versionPayload = z.object({ body: noteContentSchema });

// The content that a written or edited event holds.
export function parseNoteContent(eventKind: string, payload: JsonObject): NoteContent {
  return parseStored(eventKind, versionPayload, payload).body;
}
