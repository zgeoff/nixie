import type { WireEvent } from '@heynixie/contract';
import type { EventEnvelope } from '../types.ts';

// The clear part of an event, as a follower sees it. The payload never leaves.
export function toWireEvent(envelope: EventEnvelope): WireEvent {
  return {
    seq: envelope.seq,
    atMs: envelope.atMs,
    actorID: envelope.actorID,
    eventKind: envelope.kind,
    subject: envelope.subject,
    shortID: envelope.shortID,
    references: envelope.references.map((reference) => ({
      role: reference.role,
      target: reference.target,
    })),
    clear: envelope.clear,
    origin: envelope.origin,
    erased: envelope.payload.kind === 'erased',
  };
}
