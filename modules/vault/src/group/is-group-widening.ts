import type { RuleExceptBlock, RuleForm } from '@heynixie/policy/rules';

interface GroupMove {
  // the short IDs of the group an entry leaves and of the group it joins
  readonly fromShortID: string;
  readonly toShortID: string;
}

// Whether an allow rule in force covers a call on the entry in the new group that it misses in the
// old one: the rule lists the new group and not the old, or an except block reaches the old group
// and not the new one, whatever else the block names.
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
      isGroupReached(rule.vaultGroups, move.toShortID) &&
      !isGroupClosed(rule.except ?? [], move.toShortID) &&
      (!isGroupReached(rule.vaultGroups, move.fromShortID) ||
        (rule.except ?? []).some((block) => isBlockOnOldGroupAlone(block, move))),
  );
}

// a list that names no group reaches every group
function isGroupReached(groups: readonly string[] | undefined, shortID: string): boolean {
  return groups === undefined || groups.includes(shortID);
}

// an except block that names the group and nothing else takes every call in the group out of the rule
function isGroupClosed(blocks: readonly RuleExceptBlock[], shortID: string): boolean {
  return blocks.some((block) => {
    const { vaultGroups, ...others } = block;

    return (
      isGroupReached(vaultGroups, shortID) &&
      Object.values(others).every((value) => value === undefined)
    );
  });
}

function isBlockOnOldGroupAlone(block: RuleExceptBlock, move: GroupMove): boolean {
  return (
    block.vaultGroups !== undefined &&
    block.vaultGroups.includes(move.fromShortID) &&
    !block.vaultGroups.includes(move.toShortID)
  );
}
