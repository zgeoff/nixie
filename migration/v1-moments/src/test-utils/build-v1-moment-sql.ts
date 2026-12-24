export interface V1MomentRows {
  readonly moments: readonly {
    readonly momentID: string;
    readonly shortID: string;
    readonly thread: string;
    readonly firstSequence: number;
    readonly lastSequence: number;
    readonly state: string;
    readonly keptSequence: number;
  }[];
  readonly reflections: readonly { readonly reflectionID: string; readonly momentID: string }[];
  readonly links: readonly {
    readonly momentID: string;
    readonly itemID: string;
    readonly sequence: number;
  }[];
}

// v1's moment tables, as the pinned v1 schema stores them, with the columns the importer reads.
const V1_MOMENT_TABLES = [
  `CREATE TABLE moments (moment_id TEXT PRIMARY KEY, short_id TEXT, thread TEXT,
    first_sequence INTEGER, last_sequence INTEGER, state TEXT, kept_sequence INTEGER)`,
  'CREATE TABLE moment_reflections (reflection_id TEXT PRIMARY KEY, moment_id TEXT)',
  `CREATE TABLE moment_links (link_key TEXT PRIMARY KEY, moment_id TEXT, item_id TEXT,
    linked_sequence INTEGER)`,
];

// The SQL that creates v1's moment tables and writes the given rows, for a v1 test source's
// extraSQL. The records with a moment's words go in the source's records.
export function buildV1MomentSQL(rows: V1MomentRows): string[] {
  return [
    ...V1_MOMENT_TABLES,
    ...rows.moments.map(
      (row) =>
        `INSERT INTO moments VALUES ('${row.momentID}', '${row.shortID}', '${row.thread}', ${row.firstSequence}, ${row.lastSequence}, '${row.state}', ${row.keptSequence})`,
    ),
    ...rows.reflections.map(
      (row) => `INSERT INTO moment_reflections VALUES ('${row.reflectionID}', '${row.momentID}')`,
    ),
    ...rows.links.map(
      (row) =>
        `INSERT INTO moment_links VALUES ('${row.momentID}:${row.itemID}', '${row.momentID}', '${row.itemID}', ${row.sequence})`,
    ),
  ];
}
