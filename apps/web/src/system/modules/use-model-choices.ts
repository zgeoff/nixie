import type { ModelChoice } from './types.ts';
import { useWebModules } from './use-web-modules.ts';

// The models that any module offers. The module list never changes while the app runs, so each
// module's hook runs in the same order on every render.
export function useModelChoices(): readonly ModelChoice[] {
  const choices: ModelChoice[] = [];

  for (const module of useWebModules()) {
    if (module.useModelChoices !== undefined) {
      const offered = module.useModelChoices();

      choices.push(...offered);
    }
  }

  return choices;
}
