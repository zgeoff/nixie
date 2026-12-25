import { useWebModules } from '../../system/modules/use-web-modules.ts';

// The type of the thing that a rule may name by its ID alone, or null when the build includes none.
export function useBareSubjectType(): string | null {
  const owner = useWebModules().find((module) => module.ruleSubject !== undefined);

  return owner?.ruleSubject ?? null;
}
