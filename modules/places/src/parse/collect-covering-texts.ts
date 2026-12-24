import { match } from 'ts-pattern';
import type { Place, PlaceLevel } from '../types.ts';
import { formatPlace } from './format-place.ts';

// The text of each entry at the level that would cover the place, the narrowest first. A block reaches
// further than a mark: to a site's subdomains, and to an address with a plus part.
export function collectCoveringTexts(place: Place, level: PlaceLevel): readonly string[] {
  const texts = match(place)
    .with({ kind: 'site' }, (site) => [
      ...(site.hasSubdomains ? [] : [formatPlace(site)]),
      ...collectSelfAndParents(site.host).flatMap((host) =>
        level === 'blocked' ? [`*.${host}`, host] : [`*.${host}`],
      ),
    ])
    .with({ kind: 'mail-domain' }, (mail) => [
      ...(mail.hasSubdomains ? [] : [formatPlace(mail)]),
      ...collectSelfAndParents(mail.host).map((host) => `@*.${host}`),
    ])
    .with({ kind: 'address' }, (address) => [
      formatPlace(address),
      ...(level === 'blocked' ? collectShorterAddresses(address.local, address.host) : []),
      `@${address.host}`,
      ...collectSelfAndParents(address.host).map((host) => `@*.${host}`),
    ])
    .with({ kind: 'number' }, (number) => [formatPlace(number)])
    .exhaustive();

  return [...new Set(texts)];
}

function collectSelfAndParents(host: string): readonly string[] {
  const labels = host.split('.');

  return labels.map((_label, index) => labels.slice(index).join('.'));
}

// The address without its last plus part, then without the last two, down to the plain one.
function collectShorterAddresses(local: string, host: string): readonly string[] {
  const plus = local.lastIndexOf('+');
  const shorter = local.slice(0, Math.max(plus, 0));

  return shorter === '' ? [] : [`${shorter}@${host}`, ...collectShorterAddresses(shorter, host)];
}
