import invariant from 'tiny-invariant';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

// The page of a thread, by its ID, as the module that shows threads links it.
export function useThreadLink(): (threadID: string) => string {
  const linkThread = useWebModules().find((module) => module.linkThread !== undefined)?.linkThread;

  invariant(linkThread, 'calls need a module that shows threads');

  return linkThread;
}
