import { checkCondition } from '../condition/check-condition.ts';
import { PLACE_LIST_NAME } from '../constants.ts';
import type { RuleBody } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';

// What the client shows about a rule: each effect name no installed feature has, which matches no
// action until one is installed, each list of places that nothing keeps, and a condition that fails
// its check. known is null before the rules read the installed effects.
export function collectRuleIssues(
  body: RuleBody,
  known: ReadonlySet<string> | null,
  placeLists: ReadonlySet<string>,
): readonly string[] {
  const patterns = [
    ...(body.effects ?? []),
    ...(body.except ?? []).flatMap((block) => block.effects ?? []),
  ];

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

  const places = [body, ...(body.except ?? [])].flatMap((fields) => {
    const destinations = fields.impact?.destinations;

    return destinations === undefined || destinations === 'none'
      ? []
      : destinations.flatMap((entry) => entry.in ?? []);
  });

  const unkept = [...new Set(places)].filter(
    (place) => PLACE_LIST_NAME.test(place) && !placeLists.has(place),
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
