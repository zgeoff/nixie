import type { EventEnvelope, JsonObject } from '@heynixie/kernel';

export interface MockVersionEvent {
  readonly seq: number;
  readonly kind: string;
  readonly version: number;
  readonly body?: JsonObject;
}

// A versioned item's event as an in-memory projection sees it, for the item bed-1.
export function buildMockVersionEvent(event: MockVersionEvent) {
  const envelope: EventEnvelope = {
    eventID: `event-${String(event.seq)}`,
    seq: event.seq,
    atMs: event.seq,
    actorID: 'owner',
    kind: event.kind,
    subject: { type: 'garden.bed', id: 'bed-1' },
    shortID: null,
    references: [],
    clear: { versions: { change: event.kind, version: event.version } },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
  };

  return { ...envelope, data: event.body === undefined ? {} : { body: event.body } };
}
