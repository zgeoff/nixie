import type { EventEnvelope } from '@heynixie/kernel';

// Whether an event's payload holds the address and the keys of a browser's registration, for whoever
// copies the log out: the browser's own event, and the action that brought it.
export function canHoldRegistration(event: Pick<EventEnvelope, 'clear' | 'kind'>): boolean {
  return (
    event.kind === 'notifications.turned-on' ||
    (event.kind === 'kernel.action-started' && event.clear['operation'] === 'notifications.turn-on')
  );
}
