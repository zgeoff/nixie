import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { Placement } from '../types.ts';
import type { OutgoingRequest } from './find-binding-refusal.ts';

export interface PlacedRequest {
  readonly url: URL;
  readonly headers: Headers;
}

// The request with the secret in the one place the binding names. A stand-in header is replaced
// whole, so the guest's text around the stand-in never reaches the service.
export function buildPlacedRequest(
  placement: Placement,
  value: string,
  request: OutgoingRequest,
): PlacedRequest {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);

  match(placement)
    .with({ kind: 'query' }, (query) => {
      url.searchParams.set(query.name, value);
    })
    .with({ kind: 'header' }, { kind: 'stand-in' }, (header) => {
      const placed = header.scheme === 'bearer' ? `Bearer ${value}` : value;

      headers.set(header.header, placed);
    })
    .with({ kind: 'basic' }, (basic) => {
      const pair = Buffer.from(`${basic.user}:${value}`, 'utf8').toString('base64');

      headers.set('authorization', `Basic ${pair}`);
    })
    .with({ kind: 'typed' }, { kind: 'client' }, () => {
      invariant(false, 'the binding refused a secret that never goes in a request');
    })
    .exhaustive();

  return { url, headers };
}
