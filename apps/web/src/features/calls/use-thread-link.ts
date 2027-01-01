import { useWebModules } from '../../system/modules/use-web-modules.ts';

// The page of a thread, by its ID, as the module that shows threads links it. With no such module,
// calls link to no thread.
export function useThreadLink(): ((threadID: string) => string) | undefined {
  return useWebModules().find((module) => module.linkThread !== undefined)?.linkThread;
}
