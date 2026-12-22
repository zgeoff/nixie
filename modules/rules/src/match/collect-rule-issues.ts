import { checkCondition } from '../condition/check-condition.ts';
import { PLACE_LIST_NAME } from '../constants.ts';
import type { MatchFields, RuleBody } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';

// What is installed for a rule to name.
export interface InstalledNames {
  // null before the rules read the installed effects
  readonly effects: ReadonlySet<string> | null;
  readonly placeLists: ReadonlySet<string>;

  // null when the distribution doesn't say which cause types there are
  readonly causeTypes: ReadonlySet<string> | null;
}

// What the client shows about a rule: each effect name no installed feature has, which matches no
// action until one is installed, each cause type that nothing installed has, each list of places
// that nothing keeps, and a condition that fails its check.
export function collectRuleIssues(body: RuleBody, installed: InstalledNames): readonly string[] {
  const known = installed.effects;
  const blocks = [body, ...(body.except ?? [])];
  const patterns = blocks.flatMap((fields) => fields.effects ?? []);

  const unknownEffects =
    known === null
      ? []
      : [...new Set(patterns)].filter(
          (pattern) => ![...known].some((effect) => isPatternMatch(pattern, effect)),
        );

  const issues = unknownEffects.map(
    (pattern) =>
      `it names ${pattern}, which no installed feature has, so that name matches no action until a feature that has it is installed`,
  );

  issues.push(
    ...collectUnknownCauses(blocks, installed.causeTypes).map(
      (type) =>
        `it names the cause ${type}, which nothing installed has, so that name matches no action until something that has it is installed`,
    ),
  );

  const places = blocks.flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.flatMap((entry) => entry.in ?? []);
  });

  const unkept = [...new Set(places)].filter(
    (place) => PLACE_LIST_NAME.test(place) && !installed.placeLists.has(place),
  );

  issues.push(
    ...unkept.map(
      (name) =>
        `nothing keeps the list ${name}, so that name matches no place until something does`,
    ),
  );

  if (body.condition !== undefined) {
    const checked = checkCondition({ cel: body.condition, note: body.note });

    if (!checked.ok) {
      issues.push(`its condition fails the check (${checked.fault}: ${checked.detail})`);
    }
  }

  return issues;
}

// A rule names a cause by its type alone or as one exact subject. The kernel's own types are always
// there, though the distribution doesn't list them.
function collectUnknownCauses(
  blocks: readonly MatchFields[],
  causeTypes: ReadonlySet<string> | null,
): readonly string[] {
  if (causeTypes === null) {
    return [];
  }

  const named = blocks.flatMap((fields) => [
    ...(fields.cause ?? []),
    ...(fields.subjects ?? []).map((subject) => subject.type),
  ]);

  return [...new Set(named)].filter((type) => !type.startsWith('kernel.') && !causeTypes.has(type));
}
