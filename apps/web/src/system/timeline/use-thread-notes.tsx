import type { ReactNode } from 'react';
import { Fragment } from 'react';
import type { TimelineNotes } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { placeTimelineNotes } from './place-timeline-notes.ts';
import type { TimelineMessage } from './types.ts';

export interface ThreadNotes {
  // Every module's notes for the turn that ends at the message, or null when it has none.
  readonly renderAfter: (messageID: string) => ReactNode;

  // whether the notes of a module did not load
  readonly isFailed: boolean;
  readonly retry: () => void;
}

// What every module adds to the timeline of a thread, for the page that shows it, the conversation's
// or a task's. The module list never changes while the app runs, so each module's hook runs in the
// same order on every render.
export function useThreadNotes(
  threadID: string,
  messages: readonly TimelineMessage[],
): ThreadNotes {
  const modules = useWebModules();
  const sinceMs = messages[0]?.atMs ?? null;
  const sets: (TimelineNotes & { readonly module: string })[] = [];

  for (const module of modules) {
    if (module.useTimelineNotes !== undefined) {
      sets.push({ ...module.useTimelineNotes(threadID, sinceMs), module: module.name });
    }
  }

  const placements = sets.map((set) => ({
    set,
    placement: placeTimelineNotes(messages, set.notes),
  }));

  return {
    renderAfter: (messageID) => {
      const placed = placements.flatMap((placedSet) => {
        const notes = placedSet.placement.get(messageID);

        return notes === undefined
          ? []
          : [<Fragment key={placedSet.set.module}>{placedSet.set.render(notes)}</Fragment>];
      });

      return placed.length === 0 ? null : placed;
    },
    isFailed: sets.some((set) => set.isFailed),
    retry: () => {
      for (const set of sets) {
        if (set.isFailed) {
          set.retry();
        }
      }
    },
  };
}
