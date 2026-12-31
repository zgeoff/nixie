import { match } from 'ts-pattern';
import type { Binding, Placement } from '../types.ts';
import { findReachRefusal } from './find-reach-refusal.ts';

export interface OutgoingRequest {
  readonly url: URL;
  readonly method: string;
  readonly headers: Headers;
}

// Why the request may not carry the secret, or null when the binding allows it. A refused request is
// never sent, so the secret reaches no place the binding leaves out.
export function findBindingRefusal(binding: Binding, request: OutgoingRequest): string | null {
  const url = request.url;

  if (url.username !== '' || url.password !== '') {
    return 'the bound fetch refused a request whose URL holds a user name or password';
  }

  return findReachRefusal(binding, request) ?? findPlacementRefusal(binding.placement, request);
}

// Headers that carry an identity of their own, which only the bound fetch may set. A host header
// would name a site other than the one the binding checked.
const IDENTITY_HEADERS: ReadonlySet<string> = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'host',
]);

function findPlacementRefusal(placement: Placement, request: OutgoingRequest): string | null {
  const carried = placement.kind === 'stand-in' ? placement.header.toLowerCase() : null;
  const placed = placement.kind === 'header' ? placement.header.toLowerCase() : null;

  const refused = [...request.headers.keys()].find(
    (name) => name !== carried && (IDENTITY_HEADERS.has(name) || name === placed),
  );

  if (refused !== undefined) {
    return `the bound fetch refused a request that sets the ${refused} header, which only nixie sets`;
  }

  return match(placement)
    .with({ kind: 'header' }, { kind: 'basic' }, () => null)
    .with(
      { kind: 'typed' },
      () => 'the bound fetch refused a secret that is only ever typed into a page',
    )
    .with(
      { kind: 'client' },
      () => 'the bound fetch refused a client secret, which only a sign-in sends',
    )
    .with({ kind: 'query' }, (query) =>
      request.url.searchParams.has(query.name)
        ? `the bound fetch refused a request that sets the ${query.name} query parameter, which only nixie sets`
        : null,
    )
    .with({ kind: 'stand-in' }, (standIn) =>
      (request.headers.get(standIn.header) ?? '').includes(standIn.standIn)
        ? null
        : `the bound fetch refused a request with no stand-in in its ${standIn.header.toLowerCase()} header`,
    )
    .exhaustive();
}
