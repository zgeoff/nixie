import type { EventEnvelope } from '@heynixie/core';

// An event's envelope as core's history returns it, with the given fields replaced.
export function buildMockEnvelope(overrides: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    eventID: 'event-1',
    seq: 1,
    atMs: 1000,
    actorID: 'owner-1',
    kind: 'core.settled',
    subject: { type: 'hold', id: 'hold-1' },
    references: [],
    open: null,
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
    ...overrides,
  };
}
