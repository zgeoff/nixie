import { toStoredRule } from '../callers/to-stored-rule.ts';
import type { UnknownCallers } from '../callers/to-stored-rule.ts';
import type { ChangeInput } from '../schema/constants.ts';
import type { Callers, RuleBody } from '../types.ts';

type InputOfKind<Kind extends ChangeInput['kind']> = Extract<ChangeInput, { readonly kind: Kind }>;

// A change with the rule it writes as that rule is saved.
export type StoredChange =
  | (Omit<InputOfKind<'write'>, 'body'> & { readonly body: RuleBody })
  | (Omit<InputOfKind<'edit'>, 'body'> & { readonly body: RuleBody })
  | InputOfKind<'retire'>
  | InputOfKind<'restore'>;

export function toStoredChange(
  input: ChangeInput,
  callers: Callers,
): { readonly change: StoredChange; readonly unknown: UnknownCallers } {
  if (input.kind === 'retire' || input.kind === 'restore') {
    return { change: input, unknown: { agents: [], system: [] } };
  }

  const stored = toStoredRule(input.body, callers);

  return { change: { ...input, body: stored.body }, unknown: stored.unknown };
}
