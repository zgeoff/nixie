import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { V1Source } from '../extension/types.ts';
import { openV1Database } from '../source/open-v1-database.ts';
import type { V1Record } from '../types.ts';
import { createV1Database } from './create-v1-database.ts';

export interface V1TestSourceContents {
  readonly records: readonly V1Record[];

  // SQL run on nixie.db after the records, such as a feature's tables and rows.
  readonly extraSQL: readonly string[];

  // A later head time than the last record's, for a feature whose rows outlive the records.
  readonly headAtMs?: number;

  // What v1's vault kept in keys.db, by key ID.
  readonly kept?: ReadonlyMap<string, { readonly column: string; readonly value: string }>;
}

export interface V1TestSource {
  readonly source: V1Source;
  readonly close: () => void;
}

// A v1 source in memory for a feature importer's tests, with no keys, so every sealed value reads as
// missing, but for the vault's own. Leaves no file behind.
export function createV1TestSource(contents: V1TestSourceContents): V1TestSource {
  const folder = mkdtempSync(join(tmpdir(), 'v1-test-source-'));
  let bytes: Uint8Array;

  try {
    createV1Database(folder, {
      records: contents.records,
      attachments: [],
      keys: [],
      extraSQL: contents.extraSQL,
    });

    bytes = new Uint8Array(readFileSync(join(folder, 'nixie.db')));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }

  const database = openV1Database(bytes);

  return {
    source: {
      head: {
        recordedAtMs: Math.max(contents.records.at(-1)?.recordedAtMs ?? 0, contents.headAtMs ?? 0),
      },
      all: (text, ...params) => database.all(text, ...params),
      get: (text, ...params) => database.get(text, ...params),
      openSealed: () => Promise.resolve({ kind: 'missing' }),
      openKept: (keyID, column) => {
        const kept = contents.kept?.get(keyID);

        if (kept === undefined) {
          return Promise.resolve({ kind: 'absent' });
        }

        if (kept.column !== column) {
          return Promise.resolve({ kind: 'unreadable' });
        }

        return Promise.resolve({ kind: 'open', bytes: new TextEncoder().encode(kept.value) });
      },
    },
    close: () => {
      database.close();
    },
  };
}
