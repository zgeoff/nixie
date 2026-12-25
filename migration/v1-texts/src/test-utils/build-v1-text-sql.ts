export interface V1TextSeed {
  readonly textID: string;
  readonly shortID: string;
  readonly providerID: string;
  readonly receivedAtMs: number;
  readonly sequence: number;
}

// The statements that build v1's two tables of its phone, as its migration does, and fill them.
// claims holds the ID of each send that v1 matched to a text at the provider.
export function buildV1TextSQL(
  texts: readonly V1TextSeed[],
  claims: readonly string[] = [],
): readonly string[] {
  return [
    `CREATE TABLE phone_texts (text_id TEXT PRIMARY KEY, short_id TEXT NOT NULL UNIQUE,
      message_id TEXT NOT NULL UNIQUE, received_at INTEGER NOT NULL,
      record_sequence INTEGER NOT NULL, updated_sequence INTEGER NOT NULL) STRICT`,
    `CREATE TABLE phone_send_claims (action_id TEXT PRIMARY KEY, message_id TEXT NOT NULL UNIQUE,
      short_id TEXT NOT NULL UNIQUE, updated_sequence INTEGER NOT NULL) STRICT`,
    ...texts.map(
      (text) =>
        `INSERT INTO phone_texts VALUES ('${text.textID}', '${text.shortID}', '${text.providerID}',
          ${String(text.receivedAtMs)}, ${String(text.sequence)}, ${String(text.sequence)})`,
    ),
    ...claims.map(
      (actionID) =>
        `INSERT INTO phone_send_claims VALUES ('${actionID}', 'SM-${actionID}', 's-${actionID}', 1)`,
    ),
  ];
}
