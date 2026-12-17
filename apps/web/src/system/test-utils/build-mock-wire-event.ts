import type { WireEvent } from '../types.ts';

// An event as the live stream sends it: the clear part of one envelope, never its payload.
export function buildMockWireEvent(overrides: Partial<WireEvent> = {}): WireEvent {
  return {
    seq: 1,
    atMs: 1_800_000_000_000,
    actorID: 'actor-owner',
    eventKind: 'garden.watered',
    subject: { type: 'garden.bed', id: 'bed-1' },
    shortID: null,
    references: [],
    clear: {},
    origin: 'native',
    erased: false,
    ...overrides,
  };
}
