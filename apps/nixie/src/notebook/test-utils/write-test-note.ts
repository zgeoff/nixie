import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { NixieHost } from '../../start/open-nixie-host.ts';

export interface TestNote {
  readonly title: string;
  readonly body: string;
  readonly isPrivate?: boolean;
}

// Writes a note as the assistant does in the conversation, because you have no way to write one.
export function writeTestNote(nixie: Pick<NixieHost, 'host' | 'actors'>, note: TestNote) {
  return nixie.host
    .capability(nixie.actors.assistant, ['notebook.write'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('notebook.write', note);
}
