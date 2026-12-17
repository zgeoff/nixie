import { isDeepStrictEqual } from 'node:util';
import { match } from 'ts-pattern';
import type { RuleBody } from '../types.ts';

export type RuleChange =
  | { readonly kind: 'write'; readonly after: RuleBody }
  | { readonly kind: 'edit'; readonly before: RuleBody; readonly after: RuleBody }
  | { readonly kind: 'retire'; readonly before: RuleBody }
  | { readonly kind: 'restore'; readonly before: RuleBody };

// Only a plainly no-looser change narrows: a new ask or deny, a retired allow, a restored ask or deny,
// and an edit that keeps every match field and makes the ruling no weaker and its reach no longer.
export function isWidening(change: RuleChange): boolean {
  return match(change)
    .with({ kind: 'write' }, (write) => write.after.ruling === 'allow')
    .with({ kind: 'retire' }, (retire) => retire.before.ruling !== 'allow')
    .with({ kind: 'restore' }, (restore) => restore.before.ruling === 'allow')
    .with({ kind: 'edit' }, (edit) => isEditWidening(edit.before, edit.after))
    .exhaustive();
}

const STRENGTH = { allow: 0, ask: 1, deny: 2 } as const;

function isEditWidening(before: RuleBody, after: RuleBody): boolean {
  if (!isDeepStrictEqual(toMatchPart(before), toMatchPart(after))) {
    return after.ruling === 'allow' || before.ruling !== 'allow';
  }

  if (STRENGTH[after.ruling] < STRENGTH[before.ruling]) {
    return true;
  }

  if (after.ruling === 'allow') {
    return isLater(after.expiresAtMs, before.expiresAtMs);
  }

  if (before.ruling === 'allow') {
    return false;
  }

  return isLater(before.expiresAtMs, after.expiresAtMs);
}

function toMatchPart(body: RuleBody) {
  const { name: _name, note: _note, ruling: _ruling, expiresAtMs: _expiresAtMs, ...rest } = body;

  return rest;
}

// An allow that lasts longer, or an ask or deny that ends sooner, lets more through. No expiry is
// the latest.
function isLater(next: number | undefined, held: number | undefined): boolean {
  if (next === undefined) {
    return held !== undefined;
  }

  return held !== undefined && next > held;
}
