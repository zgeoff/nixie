import type { NixieHost } from '../start/open-nixie-host.ts';
import { getTestAgent } from './get-test-agent.ts';
import type { TestThread } from './read-test-thread.ts';

// The assistant with memory at hand, as the only one that writes a new memory. A fact it writes cites
// the thread it asks from, so pass the thread whose record the test cites.
export function buildAssistantMemory(
  nixie: Pick<NixieHost, 'host' | 'listAgents'>,
  thread?: Pick<TestThread, 'cause'>,
) {
  return nixie.host.capability(getTestAgent(nixie), ['memory.remember'], {
    cause: thread?.cause ?? [{ type: 'threads.thread', id: 'garden-inbox' }],
  });
}
