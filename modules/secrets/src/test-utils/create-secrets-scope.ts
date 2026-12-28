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
import { createSecretScrub } from '../scrub/create-secret-scrub.ts';
import type {
  SecretAuditRow,
  SecretRef,
  SecretRow,
  SecretsReadTx,
  SecretsScope,
  SecretsWriteTx,
  StoredSecrets,
  TableShape,
} from '../stored/types.ts';
import { toTableReader } from '../tables/to-table-reader.ts';
import type { SecretScrub } from '../types.ts';

// A real store and the real event log with one feature's stored secrets, for what the kernel's
// test host can't reach yet: erasing an event, rebuilding the projection and reopening the log. Transactions are built
// as the kernel builds them, so append seals the event and runs the projection in one transaction.
export async function createSecretsScope<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(owner: Owner, declare: (scrub: SecretScrub) => StoredSecrets<Owner, Type, Tables>) {
  type FeatureScope = SecretsScope<Owner, Type, Tables>;

  // The scrub lives in memory, so a restart starts with an empty one, as a new process does.
  let scrub = createSecretScrub();
  let secrets = declare(scrub);
  const featureOwner = buildOwner<Tables>(owner, secrets.migrations);

  const store = await createTestStore([EVENTS_OWNER, featureOwner]);

  const rootKey = crypto.getRandomValues(new Uint8Array(32));
  const keyRing = openLocalKeyRing(rootKey);

  const openLog = (): EventLog =>
    openEventLog({
      keyRing: openLocalKeyRing(rootKey),
      ids: { uuid: () => crypto.randomUUID() },
      projections: [buildOwnedProjections(featureOwner, [secrets.projection])],
      inMemory: [],
    });

  let log = openLog();

  await store.withWriteTransaction(async (tx) => {
    await log.bindKeyRing(tx);
    await log.syncProjections(tx);
  });

  const toReadTx = (tx: ReadTransaction): SecretsReadTx<FeatureScope> => ({
    db: featureOwner.toTables(tx),
    fingerprint: (value) => keyRing.fingerprint(owner, new TextEncoder().encode(value)).toHex(),
    readPayload: async (eventID) => {
      const read = await log.readPayload(tx, eventID);

      return toPayloadOpened(eventID, read);
    },
    readPayloads: async (eventIDs) => {
      const reads = await log.readPayloads(tx, eventIDs);

      return new Map(
        [...reads].map(([eventID, read]) => [eventID, toPayloadOpened(eventID, read)]),
      );
    },
  });

  const toWriteTx = (tx: WriteTransaction): SecretsWriteTx<FeatureScope> => ({
    ...toReadTx(tx),
    newID: () => crypto.randomUUID(),
    forget: async (subject) => {
      const erased = await log.erase(
        tx,
        { subject: { type: subject.type, id: subject.id } },
        { actorID: 'owner', atMs: 0 },
      );

      return {
        erasedEvents: erased.erasedEventIDs.length,
        erasedResults: 0,
        withdrawnQuestions: 0,
        abandonedSends: 0,
      };
    },
    dropWords: async (subject) => {
      const dropped = await log.dropWords(
        tx,
        { type: subject.type, id: subject.id },
        { actorID: 'owner', atMs: 0 },
      );

      return dropped.erasedEventIDs.length;
    },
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
    create: (value: string, label: string) =>
      store.withWriteTransaction((tx) => secrets.create(toWriteTx(tx), value, { label })),
    replace: (ref: SecretRef, value: string, base: number) =>
      store.withWriteTransaction((tx) => secrets.replace(toWriteTx(tx), ref, value, { base })),
    list: () => store.withReadTransaction((tx) => secrets.list(toReadTx(tx))),
    audit: (ref: SecretRef) => store.withReadTransaction((tx) => secrets.audit(toReadTx(tx), ref)),
    readSecret: (ref: SecretRef) =>
      secrets
        .source(ref, (work) => store.withReadTransaction((tx) => work(toReadTx(tx))))
        .read(new AbortController().signal),
    mark: (ref: SecretRef, base: number, isUnsure: boolean) =>
      secrets
        .slot(ref, {
          read: (work) => store.withReadTransaction((tx) => work(toReadTx(tx))),
          write: (work) => store.withWriteTransaction((tx) => work(toWriteTx(tx))),
        })
        .mark(base, { isUnsure, isEnded: false }),
    renew: (ref: SecretRef, value: string, base: number) =>
      secrets
        .slot(ref, {
          read: (work) => store.withReadTransaction((tx) => work(toReadTx(tx))),
          write: (work) => store.withWriteTransaction((tx) => work(toWriteTx(tx))),
        })
        .write(value, base),

    // How many events of the log a forget erased.
    countForgotten: () =>
      store.withReadTransaction(async (tx) => {
        const row = await EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select((eb) => eb.fn.countAll<number>().as('events'))
          .where('erased_why', '=', 'forget')
          .executeTakeFirstOrThrow();

        return row.events;
      }),
    withdraw: (ref: SecretRef) =>
      store.withWriteTransaction((tx) => secrets.withdraw(toWriteTx(tx), ref)),
    readLast: (ref: SecretRef) =>
      secrets
        .lastSource(ref, (work) => store.withReadTransaction((tx) => work(toReadTx(tx))))
        .read(new AbortController().signal),
    readEventIDs: () =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 100 });

        return events
          .filter((event) => event.subject.type === secrets.subjectType)
          .map((event) => event.eventID);
      }),
    readSubjects: (): Promise<readonly SubjectRef[]> =>
      store.withReadTransaction(async (tx) => {
        const events = await log.read(tx, { limit: 100 });

        return events
          .filter((event) => event.subject.type === secrets.subjectType)
          .map((event) => event.subject);
      }),
    readRows: () =>
      store.withReadTransaction(async (tx) => {
        const db = featureOwner.toTables(tx);
        const prefix = secrets.subjectType.replace('.', '_');

        const current = await toTableReader<SecretRow>(db)
          .selectFrom(`${prefix}_current`)
          .selectAll()
          .execute();

        const audit = await toTableReader<SecretAuditRow>(db)
          .selectFrom(`${prefix}_audit`)
          .selectAll()
          .orderBy('version')
          .execute();

        return { current, audit };
      }),
    getScrub: () => scrub,
    readIntoScrub: () => store.withReadTransaction((tx) => secrets.readIntoScrub(toReadTx(tx))),
    erase: (target: { readonly subject: SubjectRef } | { readonly eventID: string }) =>
      store.withWriteTransaction((tx) => log.erase(tx, target, { actorID: 'owner', atMs: 0 })),
    readPayload: (eventID: string) =>
      store.withReadTransaction((tx) => log.readPayload(tx, eventID)),
    damage: (eventID: string) => seedDamagedPayload(store, eventID),

    // Opens a new event log on the same store and root key, as a start does, and rebuilds the
    // projection from the log. The store itself stays open: the test store can't be reopened.
    restart: async () => {
      scrub = createSecretScrub();
      secrets = declare(scrub);
      log = openLog();

      await seedStaleProjections(store);

      const synced = await store.withWriteTransaction(async (tx) => {
        await log.bindKeyRing(tx);

        return log.syncProjections(tx);
      });

      invariant(synced.kind === 'synced', () => `the restart failed: ${JSON.stringify(synced)}`);
    },
    rebuild: async () => {
      await seedStaleProjections(store);

      const synced = await store.withWriteTransaction((tx) => log.syncProjections(tx));

      invariant(synced.kind === 'synced', () => `the rebuild failed: ${JSON.stringify(synced)}`);
    },
  };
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
