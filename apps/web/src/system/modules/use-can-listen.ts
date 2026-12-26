import { useWebModules } from './use-web-modules.ts';

// Whether any module can listen to a recording now. The module list never changes while the app
// runs, so each module's hook runs in the same order on every render.
export function useCanListen(): boolean {
  let canListen = false;

  for (const module of useWebModules()) {
    if (module.useCanListen !== undefined) {
      const canModuleListen = module.useCanListen();

      canListen ||= canModuleListen;
    }
  }

  return canListen;
}
