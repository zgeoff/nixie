import type { OpenActions } from './pick-open-actions.ts';

// How many actions a task has under way, split by whether they have begun where the page knows it.
export function formatOpenActions(count: number, actions: OpenActions | null): string {
  if (actions === null) {
    return count === 1 ? '1 action under way' : `${count} actions under way`;
  }

  return `actions: ${actions.queued.length} queued, ${actions.begun.length} begun`;
}
