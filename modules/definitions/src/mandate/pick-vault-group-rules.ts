import type { MandateInput } from './mandate-input-schema';

type MandateInputRule = MandateInput['rules'][number];

export type VaultGroupRulesPick =
  | { readonly status: 'ok'; readonly rules: readonly MandateInputRule[] }
  | { readonly status: 'unknown'; readonly names: readonly string[] };

// Swaps each vault group name of the rules and of their except blocks for the short ID of the group
// that holds it, so the stored rule names the group and not a name that a later group could take.
// Any name with no group refuses the whole set.
export function pickVaultGroupRules(
  rules: readonly MandateInputRule[],
  shortIDs: ReadonlyMap<string, string>,
): VaultGroupRulesPick {
  const unknown = [
    ...new Set(
      rules.flatMap((rule) =>
        [rule, ...(rule.except ?? [])].flatMap((fields) =>
          (fields.vaultGroups ?? []).filter((name) => !shortIDs.has(name)),
        ),
      ),
    ),
  ];

  if (unknown.length > 0) {
    return { status: 'unknown', names: unknown };
  }

  return {
    status: 'ok',
    rules: rules.map((rule) => {
      const swapped = toShortIDs(rule, shortIDs);

      return rule.except === undefined
        ? swapped
        : { ...swapped, except: rule.except.map((block) => toShortIDs(block, shortIDs)) };
    }),
  };
}

interface GroupFields {
  readonly vaultGroups?: readonly string[] | undefined;
}

function toShortIDs<Fields extends GroupFields>(
  fields: Fields,
  shortIDs: ReadonlyMap<string, string>,
): Fields {
  return fields.vaultGroups === undefined
    ? fields
    : { ...fields, vaultGroups: fields.vaultGroups.map((name) => shortIDs.get(name) ?? name) };
}
