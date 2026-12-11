import type { RuleForm } from '@heynixie/policy/rules';

interface GroupMove {
  // the short IDs of the group an entry leaves and of the group it joins
  readonly fromShortID: string;
  readonly toShortID: string;
}

// Whether a move between groups widens what nixie may do with the entry: an allow rule in force names
// the new group and not the old one. A rule that names no group covers both, an except block never
// narrows a rule here, and a rule past its expiry never widens one.
export function isGroupWidening(
  rules: readonly RuleForm[],
  move: GroupMove,
  nowMs: number,
): boolean {
  if (move.fromShortID === move.toShortID) {
    return false;
  }

  return rules.some((rule) => {
    const groups = rule.vaultGroups;

    return (
      rule.outcome === 'allow' &&
      groups !== undefined &&
      groups.includes(move.toShortID) &&
      !groups.includes(move.fromShortID) &&
      (rule.expires === undefined || nowMs < Date.parse(rule.expires))
    );
  });
}
