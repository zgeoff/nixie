import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { notebook } from '@heynixie/notebook';
import type { NotebookOptions } from '@heynixie/notebook';
import { NOTEBOOK_LIMITS } from './constants.ts';

export type NixieNotebookNeeds = Pick<
  NotebookOptions,
  'isOwner' | 'ownerName' | 'describeRecord' | 'readThreadModel' | 'readZone'
>;

// The notebook as the standard distribution wires it. The conversation hears of a note that the user
// forgot, and a note may supersede or dispute a memory.
export function buildNixieNotebook(needs: NixieNotebookNeeds) {
  return notebook({
    ...needs,
    ...NOTEBOOK_LIMITS,
    threadID: CONVERSATION_THREAD_ID,
    tellsForgets: true,
    mayBeDisputed: ['memory.item'],
  });
}
