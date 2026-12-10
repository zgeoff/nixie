import { readLiveAddressRefs, readOwnerAddress } from '@heynixie/connections/runtime';
import type { Log } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { PlaceRuleLists, StoredPlace } from '@heynixie/policy/place';
import { parsePlace } from '@heynixie/policy/place';
import { toPlaceEntry } from '../utils/to-place-entry';

// The addresses that are you, one for each live connection. They hold no row of the directory, so
// the page reads each one from its connection and shows it at self, under the reference of its
// address.
export async function readOwnPlaceEntries(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  stored: readonly StoredPlace[],
  lists: PlaceRuleLists,
): Promise<readonly ReturnType<typeof toPlaceEntry>[]> {
  const live = await withWriteTransaction(log.writer, (tx) => readLiveAddressRefs(tx));

  const held = new Set(stored.map((place) => place.placeID));

  const references = live.filter((reference) => !held.has(reference));

  const addresses = await Promise.all(
    references.map(async (reference) => ({
      reference,
      address: await readOwnerAddress(log, reference),
    })),
  );

  return addresses.flatMap((owned) => {
    const address = owned.address;

    if (address === null || address === '') {
      return [];
    }

    const parsed = parsePlace(address);

    return [
      toPlaceEntry(
        {
          placeID: owned.reference,
          shortID: 'self',
          key: parsed?.kind === 'address' ? parsed : { kind: 'raw', value: address },
          mark: 'self',
          storedLevel: 'self',
          name: null,
          addedBy: 'nixie_own',
          isRemoved: false,
          addedSequence: 0,
          lastUsedAt: null,
        },
        lists,
      ),
    ];
  });
}
