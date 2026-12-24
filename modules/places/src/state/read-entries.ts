import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import type { PlaceRow, PlacesScope } from '../types.ts';
import { parseAddedPayload } from './parse-added-payload.ts';
import { parseChangedPayload } from './parse-changed-payload.ts';

export interface PlaceEntry {
  readonly row: PlaceRow;

  // The place's text, or null when its record is damaged. The key in the row still holds the place.
  readonly place: string | null;
  readonly name: string | null;
}

// The rows with their sealed words, in one batch. A damaged record hides only its own words.
export async function readEntries(
  tx: Pick<ReadTx<PlacesScope>, 'readPayloads'>,
  rows: readonly PlaceRow[],
): Promise<readonly PlaceEntry[]> {
  const eventIDs = rows.flatMap((row) =>
    row.name_event_id === null || row.name_event_id === row.added_event_id
      ? [row.added_event_id]
      : [row.added_event_id, row.name_event_id],
  );

  const opened: ReadonlyMap<string, PayloadOpened> =
    eventIDs.length === 0 ? new Map() : await tx.readPayloads(eventIDs);

  return rows.map((row) => ({
    row,
    place: pickPlace(opened.get(row.added_event_id)),
    name: pickName(row, opened),
  }));
}

function pickPlace(opened: PayloadOpened | undefined): string | null {
  return opened?.kind === 'present' ? parseAddedPayload(opened.payload).place : null;
}

function pickName(row: PlaceRow, opened: ReadonlyMap<string, PayloadOpened>): string | null {
  const event = row.name_event_id === null ? undefined : opened.get(row.name_event_id);

  if (event?.kind !== 'present') {
    return null;
  }

  return row.name_event_id === row.added_event_id
    ? parseAddedPayload(event.payload).name
    : (parseChangedPayload(event.payload).name ?? null);
}
