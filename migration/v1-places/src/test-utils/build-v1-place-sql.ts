// One row of v1's directory, with the defaults of a site you marked known.
export interface V1PlaceSeed {
  readonly placeID: string;
  readonly shortID: string;
  readonly addedSequence: number;
  readonly origin?: 'added' | 'contact';
  readonly kind?: string;
  readonly trust?: string;
  readonly addedBy?: string;
  readonly name?: string;
  readonly domain?: string;
  readonly subdomains?: number;
  readonly removedSequence?: number;
  readonly nameSequence?: number;
}

// The statements that build v1's two place tables, as its migration does, and fill them. removals
// holds the place IDs of the addresses, numbers and handles you removed.
export function buildV1PlaceSQL(
  places: readonly V1PlaceSeed[],
  removals: readonly string[] = [],
): readonly string[] {
  return [
    `CREATE TABLE places (place_id TEXT PRIMARY KEY, short_id TEXT NOT NULL, origin TEXT NOT NULL,
      kind TEXT NOT NULL, trust TEXT NOT NULL, added_by TEXT NOT NULL, name TEXT, domain TEXT,
      subdomains INTEGER, added_sequence INTEGER NOT NULL, removed_sequence INTEGER,
      name_sequence INTEGER, last_used_at INTEGER) STRICT`,
    `CREATE TABLE place_removals (place_id TEXT PRIMARY KEY, removed_sequence INTEGER NOT NULL)
      STRICT`,
    ...places.map((place) => {
      const values = [
        place.placeID,
        place.shortID,
        place.origin ?? 'added',
        place.kind ?? 'site',
        place.trust ?? 'known',
        place.addedBy ?? 'you',
        place.name ?? null,
        place.domain ?? null,
        place.subdomains ?? (place.domain === undefined ? null : 0),
        place.addedSequence,
        place.removedSequence ?? null,
        place.nameSequence ?? null,
        null,
      ];

      return `INSERT INTO places VALUES (${values.map((value) => renderValue(value)).join(', ')})`;
    }),
    ...removals.map((placeID) => `INSERT INTO place_removals VALUES (${renderValue(placeID)}, 1)`),
  ];
}

function renderValue(value: string | number | null): string {
  if (value === null) {
    return 'NULL';
  }

  return typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`;
}
