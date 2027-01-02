import { buildAgentLookup } from '@heynixie/versions/test-utils';
import type { MemoryOptions } from '../types.ts';

type MemoryPorts = Pick<
  MemoryOptions,
  | 'agents'
  | 'readAgentName'
  | 'readThreadModel'
  | 'readTranscript'
  | 'describeRecord'
  | 'probeOwnMessage'
  | 'probeOwnTurn'
  | 'scrubText'
>;

// Memory's ports for a test that runs no model: no thread has a model or a transcript, no record has
// words and no secret is known.
export function buildTestPorts(): MemoryPorts {
  return {
    agents: buildAgentLookup({ userIDs: ['owner'], agentIDs: ['assistant'] }),
    readAgentName: () => Promise.resolve(null),
    scrubText: (text) => text,
    readThreadModel: () => Promise.resolve(null),
    readTranscript: () => Promise.resolve(null),
    describeRecord: () => Promise.resolve(null),
    probeOwnMessage: () => Promise.resolve(false),
    probeOwnTurn: () => Promise.resolve(false),
  };
}
