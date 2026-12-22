import type { TranscriptRecord } from '../types.ts';

// A record as agent.transcript answers it: a message that opened a turn.
export function buildMockTranscriptRecord(
  overrides: Partial<TranscriptRecord> = {},
): TranscriptRecord {
  return {
    eventID: 'event-1',
    atMs: 1_800_000_000_000,
    kind: 'input',
    turnID: 'turn-1',
    detail: {},
    text: null,
    ...overrides,
  };
}
