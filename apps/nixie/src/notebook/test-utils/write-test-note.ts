import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Actor } from '@heynixie/kernel';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { getTestAgent } from '../../test-utils/get-test-agent.ts';

export interface TestNote {
  readonly title: string;
  readonly body: string;
  readonly isPrivate?: boolean;
  readonly tags?: string[];
}

// Writes a note as an agent does in the conversation, because you have no way to write one. Left out,
// the assistant writes it.
export function writeTestNote(
  nixie: Pick<NixieHost, 'host' | 'listAgents'>,
  note: TestNote,
  writer: Actor = getTestAgent(nixie),
) {
  return nixie.host
    .capability(writer, ['notebook.write'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    })
    .act('notebook.write', note);
}
