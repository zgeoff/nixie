import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readFileSHA256 } from '../source/read-file-sha256.ts';
import type { V1Record } from '../types.ts';
import { buildV1Record } from './build-v1-record.ts';
import { createV1Database } from './create-v1-database.ts';
import { createV1Sealed } from './create-v1-sealed.ts';

export interface V1SealedRecord {
  readonly record: V1Record;
  readonly keyID: string;
  readonly content: string;

  // Each attachment's bytes, sealed at its position on the record.
  readonly attachments?: readonly Uint8Array[];
}

export interface V1SourceOptions {
  readonly deploymentKeyText: string;

  // When false, the erasure that explains the removed key is left out, so the key reads as lost.
  readonly withErasure: boolean;

  // The sealed content of the readable owner message; v1 content is a JSON object.
  readonly keptContent?: string;
  readonly schemaVersion?: number;
  readonly journalMode?: 'delete' | 'wal';

  // Keeps the forgotten record's key in keys.db, as an older keys.db beside a newer nixie.db would.
  readonly keepForgottenKey?: boolean;

  // Leaves the kept record's key out too, so keys.db holds no key of this install, as a keys.db
  // from another install would.
  readonly dropKeptKey?: boolean;

  // Bytes that replace keys.db before the fingerprint is taken, to make it unreadable.
  readonly keysBytes?: Uint8Array;

  // Records added after the built-in ones.
  readonly extraRecords?: readonly V1Record[];

  // Sealed records added after those, each under its own kept key, with its content as JSON.
  readonly extraSealedRecords?: readonly V1SealedRecord[];

  // Keys that no record names, such as the one a feature's own table was sealed under.
  readonly extraKeys?: readonly { readonly keyID: string; readonly wrapped: Uint8Array }[];

  // SQL run on nixie.db after the records and before the fingerprint, such as a feature's tables.
  readonly extraSQL?: readonly string[];
}

export interface V1SourceFiles {
  readonly sourceDir: string;
  readonly keyFile: string;
  readonly fingerprintFile: string;

  // a folder beside the source, not there yet, for the files that an import brings
  readonly filesDir: string;
}

const keptKeyID = '6f1d3a52-6a4e-4a8b-9a63-0d6c1e7f2b10';
const forgottenKeyID = '0b5e8c27-3d41-4f7a-8e2c-91a4d6b3f058';

// Writes a stopped synthetic v1 source into `folder`: an unsealed record, a sealed owner message
// with one attachment, and a sealed message whose key a finished erasure removed. Also writes the
// deployment key file and a sha256sum fingerprint of both databases.
export async function createV1Source(
  folder: string,
  options: V1SourceOptions,
): Promise<V1SourceFiles> {
  const sourceDir = join(folder, 'v1');

  const kept = await createV1Sealed({
    deploymentKeyText: options.deploymentKeyText,
    keyID: keptKeyID,
    parts: [options.keptContent ?? '{"text":"SYNTH-alpha"}', 'SYNTH-attachment'],
  });

  const forgotten = await createV1Sealed({
    deploymentKeyText: options.deploymentKeyText,
    keyID: forgottenKeyID,
    parts: ['{"text":"SYNTH-beta"}'],
  });

  const erasure = [
    buildV1Record({
      sequence: 4,
      kind: 'erasure.started',
      payload: JSON.stringify({
        erasureID: 'erasure-1',
        kind: 'forget',
        capture: {
          keys: { ids: [forgottenKeyID] },
          cleanupKeys: [],
          sessionCause: { noteID: 'note-1' },
        },
      }),
    }),
    buildV1Record({ sequence: 5, kind: 'erasure.finished', payload: '{"erasureID":"erasure-1"}' }),
  ];

  const extraSealed = await Promise.all(
    (options.extraSealedRecords ?? []).map(async (extra) => ({
      extra,
      sealed: await createV1Sealed({
        deploymentKeyText: options.deploymentKeyText,
        keyID: extra.keyID,
        parts: [extra.content, ...(extra.attachments ?? [])],
      }),
    })),
  );

  mkdirSync(sourceDir);

  createV1Database(sourceDir, {
    records: [
      buildV1Record({ sequence: 1, kind: 'task.created', payload: '{"taskID":"task-1"}' }),
      buildV1Record({
        sequence: 2,
        kind: 'owner_message',
        contentSource: 'owner',
        keyID: keptKeyID,
        sealed: kept.content,
      }),
      buildV1Record({
        sequence: 3,
        kind: 'owner_message',
        contentSource: 'owner',
        parent: 2,
        keyID: forgottenKeyID,
        sealed: forgotten.content,
      }),
      ...(options.withErasure ? erasure : []),
      ...(options.extraRecords ?? []),
      ...extraSealed.map((item) => ({
        ...item.extra.record,
        keyID: item.extra.keyID,
        sealed: item.sealed.content,
      })),
    ],
    attachments: [
      ...kept.attachments.map((sealed, position) => ({ sequence: 2, position, sealed })),
      ...extraSealed.flatMap((item) =>
        item.sealed.attachments.map((sealed, position) => ({
          sequence: item.extra.record.sequence,
          position,
          sealed,
        })),
      ),
    ],
    keys: [
      ...(options.dropKeptKey === true ? [] : [{ keyID: keptKeyID, wrapped: kept.wrapped }]),
      ...(options.keepForgottenKey === true
        ? [{ keyID: forgottenKeyID, wrapped: forgotten.wrapped }]
        : []),
      ...extraSealed.map((item) => ({ keyID: item.extra.keyID, wrapped: item.sealed.wrapped })),
      ...(options.extraKeys ?? []),
    ],
    ...(options.schemaVersion === undefined ? {} : { schemaVersion: options.schemaVersion }),
    ...(options.journalMode === undefined ? {} : { journalMode: options.journalMode }),
    ...(options.extraSQL === undefined ? {} : { extraSQL: options.extraSQL }),
  });

  if (options.keysBytes !== undefined) {
    writeFileSync(join(sourceDir, 'keys.db'), options.keysBytes);
  }

  const keyFile = join(folder, 'deployment.key');
  const fingerprintFile = join(folder, 'source.sha256');

  const nixieDigest = await readFileSHA256(join(sourceDir, 'nixie.db'));
  const keysDigest = await readFileSHA256(join(sourceDir, 'keys.db'));

  writeFileSync(keyFile, options.deploymentKeyText, { mode: 0o600 });
  writeFileSync(fingerprintFile, `${nixieDigest}  nixie.db\n${keysDigest}  keys.db\n`);

  return { sourceDir, keyFile, fingerprintFile, filesDir: join(folder, 'files') };
}
