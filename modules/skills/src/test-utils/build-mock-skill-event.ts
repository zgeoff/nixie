import type { EventEnvelope, JsonObject } from '@heynixie/kernel';

export interface MockSkillEvent {
  readonly seq: number;
  readonly change: 'written' | 'edited' | 'retired' | 'restored';
  readonly version: number;
  readonly actorID?: string;
  readonly body?: JsonObject;
}

// A skill's event as an in-memory projection sees it, for the item skill-1.
export function buildMockSkillEvent(event: MockSkillEvent) {
  const kind = `skills.skill-${event.change}`;

  const envelope: EventEnvelope = {
    eventID: `event-${String(event.seq)}`,
    seq: event.seq,
    atMs: event.seq,
    actorID: event.actorID ?? 'owner',
    kind,
    subject: { type: 'skills.skill', id: 'skill-1' },
    shortID: null,
    references: [],
    clear: { versions: { change: kind, version: event.version } },
    origin: 'native',
    payload: { kind: 'present' },
    attachments: [],
  };

  return { ...envelope, data: event.body === undefined ? {} : { body: event.body } };
}
