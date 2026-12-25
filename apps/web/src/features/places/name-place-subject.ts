import type { OutputOf } from '@heynixie/contract';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import type { ListedPlace } from './types.ts';

// A place that a question or an activity row names, by the name you gave it, or else by the place
// itself. null once it is off the list.
export async function namePlaceSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  const listed = await readListedPlace(subject.id, read);

  if (listed === null) {
    return null;
  }

  const name = listed.name ?? listed.place;

  return name === null ? "a place whose record nixie can't read" : `the place “${name}”`;
}

const MOST_LISTED = 200;

// nixie reads no place by its ID, so this goes through the list until it finds it.
async function readListedPlace(placeID: string, read: ReadAct): Promise<ListedPlace | null> {
  let after: string | null = null;

  do {
    const page: OutputOf<'places.list'> = await read('places.list', {
      limit: MOST_LISTED,
      ...(after === null ? {} : { after }),
    });

    const found = page.places.find((place) => place.placeID === placeID);

    if (found !== undefined) {
      return found;
    }

    after = page.nextAfter;
  } while (after !== null);

  return null;
}
