import { isPublicSuffix } from '@heynixie/place-form';
import { match } from 'ts-pattern';
import type { Place, PlaceLevel } from '../types.ts';
import { formatPlace } from './format-place.ts';

// What an entry at the level covers, in the words of a card.
export function formatPlaceWords(place: Place, level: PlaceLevel): string {
  return match(place)
    .with({ kind: 'site' }, (site) =>
      site.hasSubdomains || (level === 'blocked' && !isPublicSuffix(site.host))
        ? `${site.host} and every subdomain`
        : site.host,
    )
    .with({ kind: 'mail-domain' }, (mail) =>
      mail.hasSubdomains
        ? `every address at ${mail.host} and its subdomains`
        : `every address at ${mail.host}`,
    )
    .with({ kind: 'address' }, { kind: 'number' }, (one) => formatPlace(one))
    .exhaustive();
}
