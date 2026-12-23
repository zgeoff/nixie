import type { StoredEvent } from './format-event-shape.ts';

// The feature whose data keys an event may hold: the one that wrote it, or the one that owns the
// operation when the kernel records the start of a call with its input.
export function pickEventFeature(event: Pick<StoredEvent, 'kind' | 'clear'>): string {
  const operation = event.clear['operation'];

  const name =
    event.kind === 'kernel.action-started' && typeof operation === 'string'
      ? operation
      : event.kind;

  return name.split('.', 1)[0] ?? '';
}
