import type { EventEnvelope, MemoryProjection } from '@heynixie/kernel';
import { TASK_KINDS } from '../constants.ts';

export function createHistoryPositions() {
  const positions = new Map<string, { readonly seq: number; readonly atMs: number }>();

  const remember = (event: EventEnvelope) => {
    if (event.clear['outcome'] === 'failed') {
      positions.set(event.eventID, { seq: event.seq, atMs: event.atMs });
    }
  };

  const projection: MemoryProjection = {
    name: 'legacy-history-positions',
    kinds: [TASK_KINDS.runEnded],
    apply: remember,
    forget: remember,
    clear: () => {
      positions.clear();
    },
  };

  return { projection, pick: (id: string) => positions.get(id) ?? null };
}
