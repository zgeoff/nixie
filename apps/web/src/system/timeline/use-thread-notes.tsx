import type { ReactNode } from 'react';
import { Fragment } from 'react';
import type { ShownThread, TimelineAction, TimelineNotes } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { placeTimelineNotes } from './place-timeline-notes.ts';
import type { TimelineMessage } from './types.ts';

export interface ThreadNotes {
  // Every module's notes for the turn that ends at the message, or null when it has none.
  readonly renderAfter: (messageID: string, folded?: ReadonlySet<string>) => ReactNode;
  readonly actions: ReadonlyMap<string, TimelineAction>;

  // whether the notes of a module did not load
  readonly isFailed: boolean;
  readonly retry: () => void;
}

// What every module adds to the timeline of a thread, for the page that shows it. The module list never
// changes while the app runs, so each module's hook runs in the same order on every render.
export function useThreadNotes(
  thread: ShownThread,
  messages: readonly TimelineMessage[],
): ThreadNotes {
  const modules = useWebModules();
  const sets: (TimelineNotes & { readonly module: string })[] = [];

  for (const module of modules) {
    if (module.useTimelineNotes !== undefined) {
      sets.push({ ...module.useTimelineNotes(thread), module: module.name });
    }
  }

  const placements = sets.map((set) => ({
    set,
    placement: placeTimelineNotes(messages, set.notes),
  }));

  const actions = new Map<string, TimelineAction>();
  const seen = new Set<string>();

  for (const set of sets) {
    for (const note of set.notes) {
      const action = note.action;

      if (action === undefined) {
        continue;
      }

      // When an action has several independent notices, keep every one on the timeline.
      if (seen.has(action.actionID)) {
        actions.delete(action.actionID);
      } else {
        actions.set(action.actionID, action);
        seen.add(action.actionID);
      }
    }
  }

  return {
    actions,
    renderAfter: (messageID, folded) => {
      const placed = placements.flatMap((placedSet) => {
        const notes = placedSet.placement
          .get(messageID)
          ?.filter(
            (note) => note.action === undefined || folded?.has(note.action.actionID) !== true,
          );

        return notes === undefined || notes.length === 0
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
