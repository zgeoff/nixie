import { isPublicSuffix } from '@heynixie/place-form';
import { match } from 'ts-pattern';
import type { PlaceLevel, ReachedPlace } from '../types.ts';

// The text of each entry at the level that would cover the place, the most specific first. A block of
// a site also reaches its subdomains, unless the site is a public suffix.
export function collectCoveringTexts(place: ReachedPlace, level: PlaceLevel): readonly string[] {
  return match(place)
    .with({ kind: 'site' }, (site) => [
      site.host,
      `*.${site.host}`,
      ...collectParents(site.host).flatMap((parent) =>
        level === 'blocked' && !isPublicSuffix(parent) ? [parent, `*.${parent}`] : [`*.${parent}`],
      ),
    ])
    .with({ kind: 'address' }, (one) => {
      const host = one.address.slice(one.address.indexOf('@') + 1);

      return [
        one.address,
        `@${host}`,
        `@*.${host}`,
        ...collectParents(host).map((parent) => `@*.${parent}`),
      ];
    })
    .with({ kind: 'number' }, (one) => [one.number])
    .exhaustive();
}

function collectParents(host: string): readonly string[] {
  const labels = host.split('.');

  return labels.slice(1).map((_label, index) => labels.slice(index + 1).join('.'));
}
