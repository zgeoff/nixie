import type { PolicyInput, WiredRead } from '@heynixie/kernel';
import type { RuledAction } from '../types.ts';
import { readPlaces } from './read-places.ts';
import { toContactPlace } from './to-contact-place.ts';
import type { ListKeeper } from './types.ts';

// Where the action's requests go, each place with the lists that hold it.
export function readContacts(
  wired: WiredRead,
  contacts: PolicyInput['impact']['contacts'],
  lists: Readonly<Record<string, ListKeeper>>,
): Promise<RuledAction['impact']['contacts']> {
  return contacts === 'any'
    ? Promise.resolve('any')
    : readPlaces(
        wired,
        contacts.map((contact) => toContactPlace(contact)),
        lists,
      );
}
