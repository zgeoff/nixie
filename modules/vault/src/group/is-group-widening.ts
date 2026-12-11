import type { RuleExceptBlock, RuleForm } from '@heynixie/policy/rules';

interface GroupMove {
  // the short IDs of the group an entry leaves and of the group it joins
  readonly fromShortID: string;
  readonly toShortID: string;
}

// Whether an allow rule in force covers the new group and not the old one. A rule that names no group
// covers every group, an except block that names a group and nothing else takes it out of the rule,
// and a rule past its expiry covers none.
export function isGroupWidening(
  rules: readonly RuleForm[],
  move: GroupMove,
  nowMs: number,
): boolean {
  if (move.fromShortID === move.toShortID) {
    return false;
  }

  return rules.some(
    (rule) =>
      rule.outcome === 'allow' &&
      (rule.expires === undefined || nowMs < Date.parse(rule.expires)) &&
      isGroupCovered(rule, move.toShortID) &&
      !isGroupCovered(rule, move.fromShortID),
  );
}

function isGroupCovered(rule: RuleForm, shortID: string): boolean {
  const groups = rule.vaultGroups;

  return (
    (groups === undefined || groups.includes(shortID)) &&
    !(rule.except ?? []).some((block) => isGroupExcluded(block, shortID))
  );
}

// An except block that holds any field besides `vaultGroups` takes out only some calls to the group,
// so the rule still covers the group.
function isGroupExcluded(block: RuleExceptBlock, shortID: string): boolean {
  const { vaultGroups, ...others } = block;

  return (
    (vaultGroups === undefined || vaultGroups.includes(shortID)) &&
    Object.values(others).every((value) => value === undefined)
  );
}
