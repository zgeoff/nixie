import type { ActionOrigin, JsonObject, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { countNoteCharacters } from '../notes/count-note-characters.ts';
import type { NoteContent, NotebookOptions } from '../types.ts';

// What a new version keeps in clear: its length, and the thread that writes it with its model.
export async function readVersionFacts(
  wired: WiredRead,
  options: Pick<NotebookOptions, 'readThreadModel'>,
  action: Pick<ActionOrigin, 'cause'>,
  content: NoteContent,
): Promise<JsonObject> {
  const threadID = findAskingThread(action.cause);
  const thread = threadID === null ? null : await options.readThreadModel(wired, threadID);

  return { characters: countNoteCharacters(content), model: thread?.model ?? null, threadID };
}
