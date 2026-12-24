import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import { isStoreFailure } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { ERASED_KIND } from './constants.ts';
import { createDerivedAttachments } from './derived/create-derived-attachments.ts';
import type { LogInternals } from './log-internals.ts';
import { registerLogInternals } from './log-internals.ts';
import { buildStoredPayload } from './log/build-stored-payload.ts';
import { isDamagedRecord } from './log/damaged-record-error.ts';
import { eraseEventRecord } from './log/erase-event-record.ts';
import { EVENTS_OWNER } from './log/events-owner.ts';
import { findDraftIssue } from './log/find-draft-issue.ts';
import { findKeyRingIssue } from './log/find-key-ring-issue.ts';
import { findTransactionMemory, stopTransactionMemory } from './log/find-transaction-memory.ts';
import { probeHeld } from './log/probe-held.ts';
import { readCopies } from './log/read-copies.ts';
import {
  isClearIntact,
  openPayload,
  readAttachmentOf,
  readEnvelope,
  readEnvelopes,
  readEnvelopesByID,
  readPayloadOf,
  readSealedRecords,
} from './log/read-envelope.ts';
import type { SealedRecord } from './log/read-envelope.ts';
import { readErasable } from './log/read-erasable.ts';
import { readIsErased } from './log/read-is-erased.ts';
import { readLastForgetSeq } from './log/read-last-forget-seq.ts';
import { readLogRows } from './log/read-log-rows.ts';
import { readPresent } from './log/read-present.ts';
import { readSubjectState } from './log/read-subject-state.ts';
import { removeKeylessContent } from './log/remove-keyless-content.ts';
import { traceCopies } from './log/trace-copies.ts';
import { traceQuotes } from './log/trace-quotes.ts';
import { writeEventRecord } from './log/write-event-record.ts';
import { writeLastForgetSeq } from './log/write-last-forget-seq.ts';
import { applyToProjections } from './projections/apply-to-projections.ts';
import { createForgetPass } from './projections/create-forget-pass.ts';
import type { ForgetPass } from './projections/create-forget-pass.ts';
import { createMemoryFeed } from './projections/create-memory-feed.ts';
import { forgetInProjections } from './projections/forget-in-projections.ts';
import { readIsWhole } from './projections/read-is-whole.ts';
import { readProjectionVersions } from './projections/read-projection-versions.ts';
import { syncAllProjections } from './projections/sync-all-projections.ts';
import { writeAbsentProjectionsStale } from './projections/write-absent-projections-stale.ts';
import type {
  EraseTarget,
  Eraser,
  EventLog,
  IDSource,
  KeyRing,
  MarkedProjection,
  MemoryProjection,
  OwnedProjections,
  PayloadRead,
  StoppedProjection,
  WhyErased,
} from './types.ts';

export interface EventLogOptions {
  readonly keyRing: KeyRing;
  readonly ids: IDSource;
  readonly projections: readonly OwnedProjections[];
  readonly inMemory: readonly MemoryProjection[];

  // Runs once for each projection in memory that throws, inside the commit hook that fed it, so it
  // only changes memory and never throws.
  readonly onProjectionStopped?: (stopped: StoppedProjection) => void;

  // Runs in a commit hook for each table projection that an erasure or a sync left marked, and for
  // each memory projection that a replay fed on past an event.
  readonly onProjectionMarked?: (marked: MarkedProjection) => void;
}

const RESERVED_PREFIX = 'events.';
const DEFAULT_LIMIT = 100;

export function openEventLog(options: EventLogOptions): EventLog {
  const keyRing = options.keyRing;
  const ids = options.ids;
  const projections = options.projections.flatMap((owned) => owned.projections);
  const onMarked = options.onProjectionMarked ?? (() => {});

  const memory = createMemoryFeed(options.inMemory, keyRing, {
    onStopped: options.onProjectionStopped ?? (() => {}),
    onSkipped: onMarked,
  });

  const internals: LogInternals = { keyRing, ids, projections, memory, onMarked };

  const listedKinds = new Set([
    ...projections.flatMap((projection) => projection.kinds),
    ...memory.kinds,
  ]);

  const refuseUnboundKeyRing = async (tx: ReadTransaction, action: string): Promise<void> => {
    if (findTransactionMemory(tx)?.matchedKeyRings.has(keyRing) === true) {
      return;
    }

    const check = await log.checkKeyRing(tx);

    const issue = findKeyRingIssue(check);

    if (issue !== null) {
      throw new Error(`cannot ${action}: ${issue}`);
    }

    findTransactionMemory(tx)?.matchedKeyRings.add(keyRing);
  };

  const log: EventLog = {
    checkKeyRing: async (tx) => {
      const row = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_key_check')
        .select('sealed')
        .where('id', '=', 1)
        .executeTakeFirst();

      if (row === undefined) {
        return { kind: 'unbound' };
      }

      return keyRing.check.matches(row.sealed) ? { kind: 'matched' } : { kind: 'mismatched' };
    },

    bindKeyRing: async (tx) => {
      stopTransactionMemory(tx);

      const db = EVENTS_OWNER.toTables(tx);

      const check = await db.selectFrom('events_key_check').select('id').executeTakeFirst();

      if (check !== undefined) {
        return { kind: 'already-bound' };
      }

      // Keys with no check row mean a damaged file. Binding then would let a new root key seal
      // events beside keys it can never open.
      if ((await db.selectFrom('events_keys').select('key_id').executeTakeFirst()) !== undefined) {
        throw new Error(
          'cannot bind: the log holds sealed keys but no key check, so it is damaged',
        );
      }

      await db
        .insertInto('events_key_check')
        .values({ id: 1, sealed: keyRing.check.seal() })
        .execute();

      return { kind: 'bound' };
    },

    append: async (tx, draft) => {
      const issue = findDraftIssue(draft);

      if (issue !== undefined) {
        throw new Error(`cannot append ${draft.kind}: ${issue}`);
      }

      if (draft.kind.startsWith(RESERVED_PREFIX)) {
        throw new Error(`cannot append ${draft.kind}: the log owns its kinds`);
      }

      if (!listedKinds.has(draft.kind)) {
        throw new Error(`cannot append ${draft.kind}: no projection lists that kind`);
      }

      await refuseUnboundKeyRing(tx, `append ${draft.kind}`);

      const payload = buildStoredPayload(draft.payload);

      // The append joins the write transaction or covering savepoint it runs in, which rolls back
      // whole when an append fails, so a caught failure leaves no key, short ID or reference behind.
      // Inside a savepoint that covers nothing, it opens a savepoint of its own.
      return tx.withSavepoint(
        async (inner) => {
          const envelope = await writeEventRecord(
            inner,
            { keyRing, ids },
            {
              eventID: draft.eventID,
              seq: null,
              atMs: draft.atMs,
              actorID: draft.actorID,
              kind: draft.kind,
              subject: { type: draft.subject.type, id: draft.subject.id },
              shortID: draft.shortID ?? null,
              references: draft.references ?? [],
              clear: draft.clear ?? {},
              origin: 'native',
              content: {
                kind: 'present',
                payload,
                attachments: draft.attachments ?? [],
                keyID: null,
              },
            },
          );

          await applyToProjections(inner, projections, envelope, payload);
          await writeAbsentProjectionsStale(inner, projections, [envelope.kind]);

          memory.queueApply(inner, { ...envelope, data: payload });

          return envelope;
        },
        { joins: true },
      );
    },

    erase: async (tx, target, by) => {
      await refuseUnboundKeyRing(tx, 'erase');

      return tx.withSavepoint(async (inner) => {
        const why = by.why ?? 'forget';

        const matched = await readErasable(inner, target, why);

        // The stored rows, because a damaged record must not keep its words when the user forgets it.
        const found = await readLogRows(inner, matched);

        const rows = [...found.values()];
        const hasUnclear = rows.some((row) => !isClearIntact(row));
        const pass = why === 'expiry' ? buildStrictPass(internals) : createForgetPass(internals);

        for (const eventID of matched) {
          await eraseEventRecord(inner, eventID, { atMs: by.atMs, why });

          const envelope = await readEnvelope(inner, eventID);

          if (envelope === null) {
            continue;
          }

          await pass.forget(inner, envelope);

          memory.queueForget(inner, envelope);
        }

        if (matched.length > 0) {
          await writeErasedEvent(inner, internals, pass, {
            target,
            erasedEventIDs: matched,
            by: { ...by, why },
          });

          await pass.finish(inner);
        }

        return {
          erasedEventIDs: matched,
          erasedSubjectTypes: [...new Set(rows.map((row) => row.subject_type))],
          ...(hasUnclear ? { mayLeaveQuotes: true } : {}),
        };
      });
    },

    dropWords: async (tx, subject, by) => {
      await refuseUnboundKeyRing(tx, 'erase');

      const intact: string[] = [];

      for (const eventID of await readPresent(tx, subject)) {
        const isIntact = await probeIntact(tx, keyRing, eventID);

        if (isIntact) {
          intact.push(eventID);
        }
      }

      return log.erase(tx, { subject, eventIDs: intact }, { ...by, why: 'dropped' });
    },

    traceCopies: (tx, subject) => traceCopies(tx, subject),

    traceQuotes: (tx, subject) => traceQuotes(tx, { events: [], subjects: [subject] }),

    probeHeld: (tx, subject) => probeHeld(tx, subject),

    readLastForgetSeq: (tx) => readLastForgetSeq(tx),
    readIsWhole: (tx, owner, names) => {
      const missing = names.find(
        (name) => !projections.some((held) => held.owner === owner && held.name === name),
      );

      invariant(missing === undefined, () => `${owner} has no projection named ${missing}`);

      return readIsWhole(tx, owner, names);
    },

    eraseKeyless: async (tx, by) => {
      await refuseUnboundKeyRing(tx, 'erase');

      const pass = createForgetPass(internals);

      const keyless = await removeKeylessContent(tx, by.atMs);

      for (const eventID of keyless) {
        const envelope = await readEnvelope(tx, eventID);

        if (envelope !== null) {
          await pass.forget(tx, envelope);

          memory.queueForget(tx, envelope);
        }
      }

      if (keyless.length > 0) {
        await writeErasedEvent(tx, internals, pass, {
          target: { eventID: keyless[0] ?? '' },
          erasedEventIDs: keyless,
          by: { ...by, why: 'forget' },
        });

        await pass.finish(tx);
      }

      return keyless.length;
    },

    read: (tx, query) => {
      const afterSeq = query.afterSeq ?? 0;
      const limit = query.limit ?? DEFAULT_LIMIT;

      if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) {
        throw new Error('set afterSeq to a whole number of 0 or more');
      }

      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new Error('set limit to a whole number of 1 or more');
      }

      return readEnvelopes(tx, { afterSeq, limit, subject: query.subject ?? null, kinds: null });
    },

    readEnvelope: (tx, eventID) => readEnvelope(tx, eventID),
    readEnvelopes: (tx, eventIDs) => readEnvelopesByID(tx, eventIDs),
    readPayload: async (tx, eventID) => {
      const payloads = await log.readPayloads(tx, [eventID]);

      return payloads.get(eventID) ?? { kind: 'missing' };
    },

    readPayloads: async (tx, eventIDs) => {
      await refuseUnboundKeyRing(tx, 'read a payload');

      const records = await readSealedRecords(tx, eventIDs);

      return new Map(
        eventIDs.map((eventID) => [eventID, openPayloadOrDamage(keyRing, records.get(eventID))]),
      );
    },

    readAttachment: async (tx, attachmentID) => {
      await refuseUnboundKeyRing(tx, 'read an attachment');

      return readDamageAsValue(() => readAttachmentOf(tx, keyRing, attachmentID));
    },

    readIsErased: (tx, subject, afterSeq) => readIsErased(tx, subject, afterSeq),

    readHeadSeq: async (tx) => {
      const row = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select((eb) => eb.fn.max('seq').as('headSeq'))
        .executeTakeFirst();

      return row?.headSeq ?? 0;
    },

    readSubjectState: (tx, subject) => readSubjectState(tx, subject),

    readPresent: (tx, subject) => readPresent(tx, subject),

    readCopies: (tx, subject) => readCopies(tx, subject, 'copies'),

    readQuotes: (tx, subject) => readCopies(tx, subject, 'quotes'),

    eraseQuotes: async (tx, subject, by) => {
      const erased: string[] = [];

      const left = new Set<string>();
      const erasedSubjectTypes = new Set<string>();

      const pending = [subject];

      const followed = new Set([`${subject.type}/${subject.id}`]);

      for (let quoted = pending.shift(); quoted !== undefined; quoted = pending.shift()) {
        for (const eventID of await readCopies(tx, quoted, 'quotes')) {
          const isIntact = await probeIntact(tx, keyRing, eventID);

          if (!isIntact) {
            left.add(eventID);
            continue;
          }

          let result;

          try {
            result = await log.erase(tx, { eventID }, by);
          } catch (error) {
            if (isStoreFailure(error)) {
              throw error;
            }

            left.add(eventID);
            continue;
          }

          erased.push(...result.erasedEventIDs);

          for (const subjectType of result.erasedSubjectTypes) {
            erasedSubjectTypes.add(subjectType);
          }

          const envelope = await readEnvelope(tx, eventID);

          const key = envelope === null ? null : `${envelope.subject.type}/${envelope.subject.id}`;

          if (envelope === null || key === null || followed.has(key)) {
            continue;
          }

          const isErased = await readIsErased(tx, envelope.subject);

          if (isErased) {
            followed.add(key);
            pending.push(envelope.subject);
          }
        }
      }

      return {
        erasedEventIDs: erased,
        erasedSubjectTypes: [...erasedSubjectTypes],
        leftEventIDs: [...left],
      };
    },

    resolveShortID: async (tx, shortID) => {
      const row = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_short_ids')
        .select(['subject_type', 'subject_id'])
        .where('short_id', '=', shortID)
        .executeTakeFirst();

      if (row === undefined) {
        return null;
      }

      const subject = { type: row.subject_type, id: row.subject_id };

      const isErased = await readIsErased(tx, subject);

      return isErased ? null : subject;
    },

    probeShortIDTaken: async (tx, shortID) => {
      const row = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_short_ids')
        .select('short_id')
        .where('short_id', '=', shortID)
        .executeTakeFirst();

      return row !== undefined;
    },

    readShortID: async (tx, subject) => {
      const row = await EVENTS_OWNER.toTables(tx)
        .selectFrom('events_short_ids')
        .select('short_id')
        .where('subject_type', '=', subject.type)
        .where('subject_id', '=', subject.id)
        .executeTakeFirst();

      return row?.short_id ?? null;
    },

    readProjectionVersions: (tx) => readProjectionVersions(tx, projections),

    syncProjections: async (tx) => {
      await refuseUnboundKeyRing(tx, 'sync projections');

      return syncAllProjections(tx, keyRing, projections, onMarked);
    },

    replayInMemory: async (tx) => {
      await refuseUnboundKeyRing(tx, 'replay in-memory projections');

      return memory.replay(tx);
    },

    derived: createDerivedAttachments(keyRing, refuseUnboundKeyRing),
  };

  registerLogInternals(log, internals);

  return log;
}

// An expiry leaves a record whose forget throws, so its pass lets each fault through.
function buildStrictPass(writer: LogInternals): ForgetPass {
  const kinds = new Set<string>();

  return {
    forget: (tx, envelope) => {
      kinds.add(envelope.kind);

      return forgetInProjections(tx, writer.projections, envelope);
    },
    apply: (tx, envelope, payload) => {
      kinds.add(envelope.kind);

      return applyToProjections(tx, writer.projections, envelope, payload);
    },
    finish: async (tx) => {
      await writeAbsentProjectionsStale(tx, writer.projections, [...kinds]);
    },
  };
}

interface Erasure {
  readonly target: EraseTarget;
  readonly erasedEventIDs: readonly string[];
  readonly by: Eraser & { readonly why: WhyErased };
}

async function writeErasedEvent(
  tx: WriteTransaction,
  writer: LogInternals,
  pass: ForgetPass,
  erasure: Erasure,
): Promise<void> {
  const firstID = erasure.erasedEventIDs.at(0) ?? '';
  const firstEnvelope = 'subject' in erasure.target ? null : await readEnvelope(tx, firstID);
  const subject = 'subject' in erasure.target ? erasure.target.subject : firstEnvelope?.subject;

  invariant(subject !== undefined, 'an erased event vanished before its record was written');

  const envelope = await writeEventRecord(tx, writer, {
    eventID: writer.ids.uuid(),
    seq: null,
    atMs: erasure.by.atMs,
    actorID: erasure.by.actorID,
    kind: ERASED_KIND,
    subject,
    shortID: null,
    references: erasure.erasedEventIDs.map((eventID) => ({
      role: 'erases',
      target: { type: 'events.event', id: eventID },
    })),
    clear: {
      count: erasure.erasedEventIDs.length,
      target: 'subject' in erasure.target ? 'subject' : 'event',
    },
    origin: 'native',
    content: { kind: 'present', payload: {}, attachments: [], keyID: null },
  });

  if (erasure.by.why === 'forget') {
    await writeLastForgetSeq(tx, envelope.seq);
  }

  await pass.apply(tx, envelope, {});

  writer.memory.queueApply(tx, { ...envelope, data: {} });
}

// Whether the envelope, the payload and every attachment of the event open.
async function probeIntact(
  tx: ReadTransaction,
  keyRing: KeyRing,
  eventID: string,
): Promise<boolean> {
  try {
    const envelope = await readEnvelope(tx, eventID);

    await readPayloadOf(tx, keyRing, eventID);

    for (const attachment of envelope?.attachments ?? []) {
      await readAttachmentOf(tx, keyRing, attachment.attachmentID);
    }

    return true;
  } catch (error) {
    if (isDamagedRecord(error)) {
      return false;
    }

    throw error;
  }
}

// A reader that finds a damaged record returns it as a value, so damage never reads as erased or
// missing, and one damaged record never fails the others of its batch.
function openPayloadOrDamage(keyRing: KeyRing, record: SealedRecord | undefined): PayloadRead {
  try {
    return openPayload(keyRing, record);
  } catch (error) {
    return toDamage(error);
  }
}

interface Damage {
  readonly kind: 'damaged';
  readonly detail: string;
}

// Any failure but damage, such as a store error, still throws.
function toDamage(error: unknown): Damage {
  if (isDamagedRecord(error)) {
    return { kind: 'damaged', detail: error.message };
  }

  throw error;
}

async function readDamageAsValue<T>(read: () => Promise<T>): Promise<T | Damage> {
  try {
    return await read();
  } catch (error) {
    return toDamage(error);
  }
}
