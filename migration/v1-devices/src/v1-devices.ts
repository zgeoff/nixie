import { PASSKEY_SUBJECT_TYPE, buildPasskeyImportEvents } from '@heynixie/devices/import';
import type { ImportRecord } from '@heynixie/events/import';
import { importEvents } from '@heynixie/events/import';
import type {
  FeatureImporter,
  Mismatch,
  Refusal,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import type { PasskeyEvent } from './collect-passkey-mismatches.ts';
import { collectPasskeyMismatches } from './collect-passkey-mismatches.ts';
import { readV1Passkeys } from './read-v1-passkeys.ts';
import { toPasskeyImport } from './to-passkey-import.ts';

// Imports v1's passkeys into the devices service, removed ones too. A sign-in stays behind, because
// its session belongs to the old server.
export function v1Devices(): FeatureImporter {
  return {
    name: 'devices',
    tables: ['passkeys'],
    check: (source) => Promise.resolve(readDamage(source)),
    run: (source, target) => writePasskeyImport(source, target),
    verify: (source, target) => readMismatches(source, target),
  };
}

// A source with no passkeys table, or a value that the table can't hold, is damaged.
function readDamage(source: V1Source): Refusal[] {
  try {
    readV1Passkeys(source);

    return [];
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return [
      {
        code: 'source-damaged',
        detail: `the v1 passkeys can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
      },
    ];
  }
}

async function writePasskeyImport(source: V1Source, target: StagedStore) {
  const passkeys = readV1Passkeys(source);
  const records = readRecords(source, target);

  const result = await target.write((tx, log) => importEvents(tx, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported passkey event (${result.reason}): ${result.detail}`,
    );
  }

  const removed = passkeys.filter((passkey) => passkey.revokedAtMs !== null).length;

  return {
    counts: { live: passkeys.length - removed, removed },
    excluded: [],
    accounted: {
      passkeys: {
        kind: 'rows',
        imported: passkeys.length,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    } as const,
  };
}

function readRecords(source: V1Source, target: StagedStore): readonly ImportRecord[] {
  return readV1Passkeys(source).flatMap((passkey) =>
    buildPasskeyImportEvents(toPasskeyImport(passkey, target), () => crypto.randomUUID()),
  );
}

async function readMismatches(source: V1Source, target: StagedStore): Promise<Mismatch[]> {
  const expected = collectPasskeyEvents(readRecords(source, target));

  const staged = await readStagedPasskeys(target);

  return collectPasskeyMismatches(expected, staged);
}

function collectPasskeyEvents(
  records: readonly ImportRecord[],
): ReadonlyMap<string, readonly PasskeyEvent[]> {
  const events = Map.groupBy(records, (record) => record.subject.id);

  return new Map(
    [...events].map(([passkeyID, own]) => [
      passkeyID,
      own.map((record) => ({
        kind: record.kind,
        atMs: record.atMs,
        actorID: record.actorID,
        payload: record.content.kind === 'present' ? record.content.payload : null,
      })),
    ]),
  );
}

const PAGE_SIZE = 1000;

// The events of every passkey in the staged store, by passkey ID, each payload opened.
function readStagedPasskeys(
  target: StagedStore,
): Promise<ReadonlyMap<string, readonly PasskeyEvent[]>> {
  return target.read(async (tx, log) => {
    const events = new Map<string, PasskeyEvent[]>();

    let afterSeq = 0;

    for (;;) {
      const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

      for (const event of page.filter((one) => one.subject.type === PASSKEY_SUBJECT_TYPE)) {
        const payload = await log.readPayload(tx, event.eventID);

        const own = events.get(event.subject.id) ?? [];

        own.push({
          kind: event.kind,
          atMs: event.atMs,
          actorID: event.actorID,
          payload: payload.kind === 'present' ? payload.payload : null,
        });

        events.set(event.subject.id, own);
      }

      const last = page.at(-1);

      if (last === undefined) {
        return events;
      }

      afterSeq = last.seq;
    }
  });
}
