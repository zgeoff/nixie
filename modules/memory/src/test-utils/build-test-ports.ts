import type { MemoryOptions } from '../types.ts';

type MemoryPorts = Pick<
  MemoryOptions,
  | 'readThreadModel'
  | 'readTranscript'
  | 'describeRecord'
  | 'probeOwnMessage'
  | 'probeOwnTurn'
  | 'readOwnNotesGrant'
>;

// Memory's ports for a test that runs no model: no thread has a model or a transcript, no record has
// words, and every thread may write the assistant's own notes.
export function buildTestPorts(): MemoryPorts {
  return {
    readThreadModel: () => Promise.resolve(null),
    readTranscript: () => Promise.resolve(null),
    describeRecord: () => Promise.resolve(null),
    probeOwnMessage: () => Promise.resolve(false),
    probeOwnTurn: () => Promise.resolve(false),
    readOwnNotesGrant: () => Promise.resolve(true),
  };
}
