import { isDeepStrictEqual } from 'node:util';
import { match } from 'ts-pattern';
import type { MatchFields, RuleBody } from '../types.ts';
import { isNarrowerMatch } from './is-narrower-match.ts';

export type RuleChange =
  | { readonly kind: 'write'; readonly after: RuleBody }
  | { readonly kind: 'edit'; readonly before: RuleBody; readonly after: RuleBody }
  | { readonly kind: 'retire'; readonly before: RuleBody }
  | { readonly kind: 'restore'; readonly before: RuleBody };

// Only a plainly no-looser change narrows: a new ask or deny, a retired allow, a restored ask or deny,
// and an edit that makes the ruling no weaker, its reach no longer and its match no looser.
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
  // An ask or a deny in place of an allow lets nothing more through, whatever it matches.
  if (before.ruling === 'allow' && after.ruling !== 'allow') {
    return false;
  }

  if (!isMatchNoLooser(before, after)) {
    return true;
  }

  if (STRENGTH[after.ruling] < STRENGTH[before.ruling]) {
    return true;
  }

  if (after.ruling === 'allow') {
    return isLater(after.expiresAtMs, before.expiresAtMs);
  }

  return isLater(before.expiresAtMs, after.expiresAtMs);
}

// Whether the edit leaves an allow covering no more, or an ask or a deny catching no less. A block
// takes away from what its rule matches, so an allow may gain one and an ask or a deny may lose one.
function isMatchNoLooser(before: RuleBody, after: RuleBody): boolean {
  const isAllow = before.ruling === 'allow';
  const [fewer, more] = isAllow ? [before, after] : [after, before];
  const [narrow, wide] = isAllow ? [after, before] : [before, after];

  const hasEveryBlock = (fewer.except ?? []).every((block) =>
    (more.except ?? []).some((other) => isDeepStrictEqual(block, other)),
  );

  return (
    before.condition === after.condition &&
    hasEveryBlock &&
    isNarrowerMatch(toMatchFields(narrow), toMatchFields(wide), isAllow)
  );
}

function toMatchFields(body: RuleBody): MatchFields {
  const {
    name: _name,
    note: _note,
    ruling: _ruling,
    expiresAtMs: _expiresAtMs,
    except: _except,
    condition: _condition,
    ...fields
  } = body;

  return fields;
}

// An allow that lasts longer, or an ask or deny that ends sooner, lets more through. No expiry is
// the latest.
function isLater(next: number | undefined, held: number | undefined): boolean {
  if (next === undefined) {
    return held !== undefined;
  }

  return held !== undefined && next > held;
}
