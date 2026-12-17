import type { TimelineNotes } from './types.ts';
import { useWebModules } from './use-web-modules.ts';

export interface ModuleTimelineNotes {
  readonly sets: readonly (TimelineNotes & { readonly module: string })[];
  readonly isFailed: boolean;
  readonly retry: () => void;
}

// Every module's notes for the conversation. The module list never changes while the app runs, so
// each module's hook runs in the same order on every render.
export function useModuleTimelineNotes(): ModuleTimelineNotes {
  const modules = useWebModules();
  const sets: (TimelineNotes & { readonly module: string })[] = [];

  for (const module of modules) {
    if (module.useTimelineNotes !== undefined) {
      sets.push({ ...module.useTimelineNotes(), module: module.name });
    }
  }

  return {
    sets,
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
