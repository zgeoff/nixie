import {
  EVENTS_OWNER,
  buildOwnedProjections,
  openEventLog,
  openLocalKeyRing,
} from '@heynixie/events';
import type { EventLog, PayloadRead } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import type { PayloadOpened, SubjectID, SubjectRef } from '@heynixie/kernel';
import { buildOwner } from '@heynixie/storage';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import invariant from 'tiny-invariant';
import { toTableReader } from '../tables/to-table-reader.ts';
import type {
  AuditRow,
  Settings,
  SettingsReadTx,
  SettingsScope,
  SettingsWriteTx,
  TableShape,
} from '../types.ts';

// A real store and the real event log with one feature's settings, for what the kernel's test host
// can't reach yet: erasing an event and rebuilding the projection. Transactions are built as the
// kernel builds them, so append seals the event and runs the projection in the same transaction.
export async function createSettingsScope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Values,
>(owner: Owner, settings: Settings<Owner, Type, Tables, Values>) {
  type FeatureScope = SettingsScope<Owner, Type, Tables>;

  const featureOwner = buildOwner<Tables>(owner, settings.migrations);

  const store = await createTestStore([EVENTS_OWNER, featureOwner]);

  const rootKey = crypto.getRandomValues(new Uint8Array(32));

  const log = openEventLog({
    keyRing: openLocalKeyRing(rootKey),
    ids: { uuid: () => crypto.randomUUID() },
    projections: [buildOwnedProjections(featureOwner, [settings.projection])],
    inMemory: [],
  });

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);
  });

  const toReadTx = (tx: ReadTransaction): SettingsReadTx<FeatureScope> => ({
    db: featureOwner.toTables(tx),
    readPayloads: (eventIDs) => readPayloadsOpened(log, tx, eventIDs),
  });

  const toWriteTx = (tx: WriteTransaction): SettingsWriteTx<FeatureScope> => ({
    ...toReadTx(tx),
    newSubject: (type) => ({ type, id: toSubjectID(type, crypto.randomUUID()) }),
    append: async (event) => {
      const named = await log.readShortID(tx, event.subject);

      return log.append(tx, {
        ...event,
        payload: event.payload ?? {},
        eventID: crypto.randomUUID(),
        atMs: 0,
        actorID: 'owner',
        shortID: named === null ? `s${crypto.randomUUID()}` : null,
      });
    },
  });

  return {
    store,
    change: (patch: unknown) =>
      store.withWriteTransaction((tx) => settings.change(toWriteTx(tx), patch)),
    read: () => store.withReadTransaction((tx) => settings.read(toReadTx(tx))),
    readAudit: () =>
      store.withReadTransaction((tx) =>
        toTableReader<AuditRow>(featureOwner.toTables(tx))
          .selectFrom(`${settings.subjectType.replace('.', '_')}_audit`)
          .selectAll()
          .orderBy('version')
          .execute(),
      ),
    readEventIDs: () =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 100 });

        return events
          .filter((event) => event.subject.type === settings.subjectType)
          .map((event) => event.eventID);
      }),
    readSubject: (): Promise<SubjectRef | null> =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 100 });

        return events.find((event) => event.subject.type === settings.subjectType)?.subject ?? null;
      }),
    erase: (target: { readonly subject: SubjectRef } | { readonly eventID: string }) =>
      store.withWriteTransaction((tx) => log.erase(tx, target, { actorID: 'owner', atMs: 0 })),
    damage: (eventID: string) => seedDamagedPayload(store, eventID),
    rebuild: async () => {
      await seedStaleProjections(store);

      const synced = await store.withWriteTransaction((tx) => log.syncProjections(tx));

      invariant(synced.kind === 'synced', () => `the rebuild failed: ${JSON.stringify(synced)}`);
    },
  };
}

async function readPayloadsOpened(
  log: EventLog,
  tx: ReadTransaction,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, PayloadOpened>> {
  const reads = await log.readPayloads(tx, eventIDs);

  return new Map([...reads].map(([eventID, read]) => [eventID, toPayloadOpened(eventID, read)]));
}

// As the kernel opens a payload for a feature: a missing payload is damage, never erasure.
function toPayloadOpened(eventID: string, read: PayloadRead): PayloadOpened {
  if (read.kind === 'present' || read.kind === 'damaged') {
    return read;
  }

  if (read.kind === 'erased') {
    return { kind: 'erased', why: read.why };
  }

  return { kind: 'damaged', detail: `the payload of ${eventID} is missing` };
}

function toSubjectID<Type extends string>(type: Type, value: string): SubjectID<Type> {
  invariant(isSubjectID(type, value), 'a subject ID is never empty');

  return value;
}

// The kernel brands each subject ID with its type when it mints one.
function isSubjectID<Type extends string>(_type: Type, value: string): value is SubjectID<Type> {
  return value.length > 0;
}
