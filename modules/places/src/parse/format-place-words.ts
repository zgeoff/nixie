import { match } from 'ts-pattern';
import type { Place, PlaceLevel } from '../types.ts';
import { formatPlace } from './format-place.ts';

// What an entry at the level covers, in the words of a card.
export function formatPlaceWords(place: Place, level: PlaceLevel): string {
  return match(place)
    .with({ kind: 'site' }, (site) => {
      const host = site.hasSubdomains ? site.host : formatPlace(site);

      return site.hasSubdomains || level === 'blocked' ? `${host} and every subdomain` : host;
    })
    .with({ kind: 'mail-domain' }, (mail) =>
      mail.hasSubdomains
        ? `every address at ${mail.host} and its subdomains`
        : `every address at ${mail.host}`,
    )
    .with({ kind: 'address' }, { kind: 'number' }, (one) => formatPlace(one))
    .exhaustive();
}
