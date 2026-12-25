import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { WIDENS_PLACES } from '../constants.ts';
import { writeEntry } from '../state/write-entry.ts';
import type { PlacesOptions, PlacesScope } from '../types.ts';
import { describePlaceRefusal } from './describe-place-refusal.ts';
import { formatAskedPlace } from './format-asked-place.ts';
import { openHeldEntries } from './open-held-entries.ts';
import { placeFields, placeOutput } from './place-fields.ts';
import { placeRefusal } from './place-refusal.ts';
import type { PlaceRefusal } from './place-refusal.ts';
import { readWantedPlace } from './read-wanted-place.ts';
import type { ReadPlace, WantedPlace } from './read-wanted-place.ts';
import { toPlaceID } from './to-place-id.ts';

const contactInput = z.strictObject({
  place: placeFields.place.describe(
    'The one address, number or site to mark, such as sam@example.org or +44 7700 900123.',
  ),
  name: placeFields.name
    .describe('What to call the contact, such as Sam (plumber). Leave it out for no name.')
    .exactOptional(),
});

type ContactInput = z.output<typeof contactInput>;

type AskedTx = Pick<ReadTx<PlacesScope>, 'db' | 'fingerprint' | 'wired'>;

// Asks you to mark one contact known, with a name.
export function buildProposeContact(
  options: Pick<PlacesOptions, 'own'>,
): Operation<PlacesScope, ContactInput, z.output<typeof placeOutput>, PlaceRefusal> {
  const readContact = async (tx: AskedTx, input: ContactInput): Promise<ReadPlace> => {
    const read = await readWantedPlace(tx, options, input.place);

    return read.kind === 'refused' ? read : pickContact(read.wanted, input.place);
  };

  return {
    description:
      "Asks {{ owner.name }} to mark one address, phone number or site as a known contact, and returns its ID once {{ owner.name }} says yes. Use it when {{ owner.name }} wants you to write to someone regularly, or when a message waited for {{ owner.name }} because the contact wasn't known. A rule that names @known covers a known contact. It always asks. For several places, or to block one, use places_propose.",
    toolName: 'places_propose_contact',
    input: contactInput,
    output: placeOutput,
    refusal: placeRefusal,
    describeRefusal: describeContactRefusal,
    check: async (input, tx) => {
      const read = await readContact(tx, input);

      return read.kind === 'refused' ? read : undefined;
    },
    impact: () => WIDENS_PLACES,
    describe: async (input, tx) => {
      await openHeldEntries(tx, [input.place]);

      return {
        sentence: 'Mark a contact known',
        fields: [
          { label: 'Place', value: formatAskedPlace(input.place, 'known') },
          ...(input.name === undefined ? [] : [{ label: 'Name', value: input.name }]),
        ],
      };
    },
    apply: async (tx, input) => {
      const read = await readContact(tx, input);

      if (read.kind === 'refused') {
        return read;
      }

      const wanted = read.wanted;

      if (wanted.row !== null) {
        return done({ placeID: toPlaceID(wanted.row.place_id), isNew: false });
      }

      const placeID = await writeEntry(tx, {
        kind: wanted.place.kind,
        text: wanted.text,
        level: 'known',
        name: input.name ?? null,
        addedBy: 'proposal',
      });

      return done({ placeID: toPlaceID(placeID), isNew: true });
    },
  };
}

function pickContact(wanted: WantedPlace, asked: string): ReadPlace {
  const place = wanted.place;

  // a contact is one place, so nothing that covers several can be one
  if (place.kind === 'mail-domain' || (place.kind === 'site' && place.hasSubdomains)) {
    return { kind: 'refused', refusal: { kind: 'unreadable', place: asked } };
  }

  if (wanted.isOwn) {
    return { kind: 'refused', refusal: { kind: 'yours', place: wanted.text } };
  }

  return wanted.row?.level === 'blocked'
    ? { kind: 'refused', refusal: { kind: 'blocked', placeID: toPlaceID(wanted.row.place_id) } }
    : { kind: 'read', wanted };
}

// A contact is one place, so text that names several, such as a mail domain, is no contact either.
function describeContactRefusal(refusal: PlaceRefusal): string {
  return refusal.kind === 'unreadable'
    ? `"${refusal.place}" doesn't name one address, phone number or site, so it can't be a contact. Write an address alone, with no name around it, and a number with its country, such as +44 7700 900123. For a whole mail domain, or a site with its subdomains, use places_propose.`
    : describePlaceRefusal(refusal);
}
