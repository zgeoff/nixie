import type { PromptID, PromptOverride, PromptRegistry } from '../types.ts';
import { collectAcceptedPaths } from './collect-accepted-paths.ts';
import { collectTemplatePaths } from './collect-template-paths.ts';
import { RETIRED_NAMES } from './constants.ts';

export interface PromptOverrideProblem {
  readonly part: string | null;
  readonly reason: string;
}

export function checkPromptOverride(
  registry: PromptRegistry,
  id: PromptID,
  override: PromptOverride,
): readonly PromptOverrideProblem[] {
  const partProblems = Object.entries(override.parts).flatMap(([part, text]) => {
    const accepted = collectAcceptedPaths(registry, id, part);

    return collectUnknownPaths(text, accepted).map((path) => ({
      part,
      reason: `the ${part} part of the ${id} prompt reads {{ ${path} }}, which it does not accept; ${formatFix(path, accepted)}`,
    }));
  });

  const accepted = collectAcceptedPaths(registry, id, null);

  const templateProblems =
    override.template === null
      ? []
      : collectUnknownPaths(override.template, accepted).map((path) => ({
          part: null,
          reason: `the template of the ${id} prompt reads {{ ${path} }}, which it does not accept; ${formatFix(path, accepted)}`,
        }));

  return [...partProblems, ...templateProblems];
}

function collectUnknownPaths(text: string, accepted: readonly string[]): readonly string[] {
  return [...new Set(collectTemplatePaths(text))].filter((path) => !accepted.includes(path));
}

function formatFix(path: string, accepted: readonly string[]): string {
  const retired = RETIRED_NAMES[path.replace(/^parts\./u, '')];

  if (retired !== undefined) {
    return retired;
  }

  return `it accepts ${accepted.length === 0 ? 'no path' : accepted.join(', ')}`;
}
