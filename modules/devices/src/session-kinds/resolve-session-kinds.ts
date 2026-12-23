import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { DevicesOptions, SessionKind } from '../types.ts';

export interface SessionKinds {
  readonly first: SessionKind;

  // The names of the kinds that a code signs in, the first kind first.
  readonly byCode: readonly [string, ...string[]];

  // The actor IDs of every kind.
  readonly actorIDs: ReadonlySet<string>;

  // The kind of a stored session or code, where null is the first kind, or null for one that the
  // distribution no longer has.
  readonly findKind: (name: string | null) => SessionKind | null;

  // The kind of a fixed token's digest, or null for a digest that the settings don't hold.
  readonly findFixedKind: (digest: string) => string | null;
}

const digestSchema = z.hash('sha256');

// The kinds of session a distribution declares. A mistake in the declaration throws as it is built.
export function resolveSessionKinds(
  options: Pick<DevicesOptions, 'fixedTokens' | 'sessionKinds'>,
): SessionKinds {
  const [first, ...others] = options.sessionKinds;

  const kinds = new Map(options.sessionKinds.map((kind) => [kind.name, kind]));
  const fixed = new Map<string, string>();

  invariant(kinds.size === options.sessionKinds.length, 'two kinds of session share a name');

  invariant(
    others.every((kind) => kind.hasFeed !== true),
    'only the first kind of session has a feed',
  );

  for (const token of options.fixedTokens ?? []) {
    invariant(
      kinds.has(token.sessionKind) && token.sessionKind !== first.name,
      `a fixed token names the kind ${token.sessionKind}, which is not one after the first`,
    );

    invariant(
      digestSchema.safeParse(token.digest).success,
      'a fixed token needs its SHA-256 in lowercase hex',
    );

    fixed.set(token.digest, token.sessionKind);
  }

  const named = new Set(fixed.values());

  return {
    first,
    byCode: [first.name, ...others.map((kind) => kind.name).filter((name) => !named.has(name))],
    actorIDs: new Set(options.sessionKinds.map((kind) => kind.actor.id)),
    findKind: (name) => (name === null ? first : (kinds.get(name) ?? null)),
    findFixedKind: (digest) => fixed.get(digest) ?? null,
  };
}
