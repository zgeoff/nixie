import type { MemoryOptions } from '../types.ts';

type MemoryPorts = Pick<
  MemoryOptions,
  | 'readThreadModel'
  | 'readTranscript'
  | 'describeRecord'
  | 'probeOwnMessage'
  | 'probeOwnTurn'
  | 'readOwnNotesGrant'
  | 'scrubText'
>;

// Memory's ports for a test that runs no model: no thread has a model or a transcript, no record has
// words, no secret is known, and every thread may write the assistant's own notes.
export function buildTestPorts(): MemoryPorts {
  return {
    scrubText: (text) => text,
    readThreadModel: () => Promise.resolve(null),
    readTranscript: () => Promise.resolve(null),
    describeRecord: () => Promise.resolve(null),
    probeOwnMessage: () => Promise.resolve(false),
    probeOwnTurn: () => Promise.resolve(false),
    readOwnNotesGrant: () => Promise.resolve(true),
  };
}
