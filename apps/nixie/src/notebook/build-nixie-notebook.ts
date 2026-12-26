import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { notebook } from '@heynixie/notebook';
import type { NotebookOptions } from '@heynixie/notebook';
import { DEFAULT_MAX_NOTES, DEFAULT_NOTE_CHARS } from './constants.ts';

export interface NixieNotebookNeeds extends Pick<
  NotebookOptions,
  | 'isOwner'
  | 'ownerName'
  | 'describeRecord'
  | 'readIsRetired'
  | 'readShortID'
  | 'readThreadModel'
  | 'readZone'
  | 'scrubText'
> {
  readonly maxNotes: number | undefined;
  readonly noteChars: number | undefined;
}

// The notebook as the standard distribution wires it. The conversation hears of a note that the user
// forgot, and a note may link to a memory, a moment, a message or a tool use.
export function buildNixieNotebook(needs: NixieNotebookNeeds) {
  return notebook({
    ...needs,
    maxNotes: needs.maxNotes ?? DEFAULT_MAX_NOTES,
    noteChars: needs.noteChars ?? DEFAULT_NOTE_CHARS,
    threadID: CONVERSATION_THREAD_ID,
    linksTo: {
      memory: ['memory.item'],
      moment: ['moments.moment'],
      event: ['threads.message', 'kernel.action'],
    },
  });
}
