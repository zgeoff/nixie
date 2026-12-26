import type { EventEnvelope, JsonObject } from '@heynixie/kernel';
import invariant from 'tiny-invariant';

export interface MockVersionEvent {
  readonly seq: number;
  readonly kind: string;
  readonly version: number;
  readonly body?: JsonObject;
}

const CHANGES: Readonly<Record<string, string>> = {
  written: 'write',
  edited: 'edit',
  retired: 'retire',
  restored: 'restore',
};

// A versioned item's event as an in-memory projection sees it, for the item bed-1.
export function buildMockVersionEvent(event: MockVersionEvent) {
  const change = CHANGES[event.kind.slice(event.kind.lastIndexOf('-') + 1)];

  invariant(change !== undefined, () => `${event.kind} is no kind of a versioned item`);

  const envelope: EventEnvelope = {
    eventID: `event-${String(event.seq)}`,
    seq: event.seq,
    atMs: event.seq,
    actorID: 'owner',
    kind: event.kind,
    subject: { type: 'garden.bed', id: 'bed-1' },
    shortID: null,
    references: [],
    clear: { versions: { change, version: event.version } },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
  };

  return { ...envelope, data: event.body === undefined ? {} : { body: event.body } };
}
