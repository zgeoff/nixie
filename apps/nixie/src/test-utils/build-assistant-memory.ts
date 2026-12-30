import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { NixieHost } from '../start/open-nixie-host.ts';

// The assistant in its conversation with memory at hand, as the only one that writes a new memory.
export function buildAssistantMemory(nixie: Pick<NixieHost, 'host' | 'actors'>) {
  return nixie.host.capability(nixie.actors.assistant, ['memory.remember'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });
}
