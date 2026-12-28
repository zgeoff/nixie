import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { EVENTS_OWNER, KEY_TABLES, openEventLog } from '@heynixie/events';
import type { KeyRing } from '@heynixie/events';
import type { IDSource, Log } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';
import { readFileDamage } from '../backup/read-file-damage.ts';
import { openSqliteStore } from '../open-sqlite-store.ts';
import { restoreStoreCopy } from '../restore-store-copy.ts';
import { COPY_FILES } from '../write-store-copy.ts';

export interface CopyCheckOptions {
  // Where it joins the copy's two files, on a disk that can hold a store. Nothing stays there.
  readonly storePath: string;
  readonly listKeptFiles:
    | ((store: Pick<Store, 'withReadTransaction'>) => Promise<readonly string[]>)
    | undefined;
  readonly keyRing: KeyRing;

  // How many sealed values it opens.
  readonly sample: number;
  readonly ids: IDSource;
  readonly log: Log;
}

export type CheckedCopy =
  | { readonly kind: 'opens'; readonly keptFiles: readonly string[] }
  | { readonly kind: 'broken'; readonly reason: string };

// Joins the copy's two files as a restore does, into a store that goes at the end, and opens a sample
// of what it holds.
export async function checkStoreCopy(
  folder: string,
  options: CopyCheckOptions,
): Promise<CheckedCopy> {
  const storePath = options.storePath;

  for (const name of [COPY_FILES.data, COPY_FILES.apart]) {
    const damage = await readFileDamage(join(folder, name));

    if (damage !== null) {
      const what = damage.kind === 'damaged' ? 'is damaged' : "can't be read";

      return { kind: 'broken', reason: `the ${name} ${what}: ${damage.reason}` };
    }
  }

  try {
    await removeStore(storePath);

    const joined = await restoreStoreCopy({
      dataPath: join(folder, COPY_FILES.data),
      apartPath: join(folder, COPY_FILES.apart),
      apart: KEY_TABLES,
      storePath,
      lineID: options.ids.uuid(),
    });

    if (joined.kind === 'refused') {
      return { kind: 'broken', reason: `the keys and the data don't join: ${joined.reason}` };
    }

    const opened = await openSqliteStore(storePath, { log: options.log });

    if (opened.kind !== 'opened') {
      return { kind: 'broken', reason: `the joined store doesn't open: ${opened.kind}` };
    }

    try {
      return await readCopy(opened.store, options);
    } finally {
      await opened.store.close();
    }
  } finally {
    await removeStore(storePath);
  }
}

// The files of a store that is open, and of a join that was cut short.
const STORE_SUFFIXES = ['', '-wal', '-shm', '-lock', '.partial', '.partial-wal', '.partial-shm'];

async function removeStore(storePath: string): Promise<void> {
  for (const suffix of STORE_SUFFIXES) {
    await rm(`${storePath}${suffix}`, { force: true });
  }
}

async function readCopy(store: Store, options: CopyCheckOptions): Promise<CheckedCopy> {
  const mark = await store.readCopyMark();

  if (mark === null) {
    return { kind: 'broken', reason: 'the copy carries no mark' };
  }

  const log = openEventLog({
    keyRing: options.keyRing,
    ids: options.ids,
    projections: [],
    inMemory: [],
  });

  const issue = await store.withReadTransaction(async (tx) => {
    const ring = await log.checkKeyRing(tx);

    if (ring.kind !== 'matched') {
      return "this nixie's root key doesn't open the copy";
    }

    const sample = await EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('event_id')
      .where('erased', '=', 0)
      .where('key_id', 'is not', null)
      .orderBy(sql`random()`)
      .limit(options.sample)
      .execute();

    const payloads = await log.readPayloads(
      tx,
      sample.map((row) => row.event_id),
    );

    const closed = [...payloads.values()].filter((payload) => payload.kind !== 'present');

    return closed.length === 0
      ? null
      : `${String(closed.length)} of ${String(sample.length)} sealed values don't open`;
  });

  if (issue !== null) {
    return { kind: 'broken', reason: issue };
  }

  const keptFiles = options.listKeptFiles === undefined ? [] : await options.listKeptFiles(store);

  return { kind: 'opens', keptFiles };
}
