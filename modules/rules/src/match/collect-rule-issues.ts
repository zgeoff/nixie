import { checkCondition } from '../condition/check-condition.ts';
import type { RuleBody } from '../types.ts';
import { isPatternMatch } from './is-pattern-match.ts';

// What the client shows about a rule: each effect name no installed feature has, which matches no
// action until one is installed, and a condition that fails its check. known is null before the
// rules read the installed effects.
export function collectRuleIssues(
  body: RuleBody,
  known: ReadonlySet<string> | null,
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

  if (body.condition !== undefined) {
    const checked = checkCondition({ cel: body.condition, note: body.note });

    if (!checked.ok) {
      issues.push(`its condition fails the check (${checked.fault}: ${checked.detail})`);
    }
  }

  return issues;
}
