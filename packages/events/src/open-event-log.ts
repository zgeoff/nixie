import type { Sql } from '@heynixie/storage';
import { ERASED_KIND } from './constants.ts';
import { registerLogInternals } from './log-internals.ts';
import { buildStoredPayload } from './log/build-stored-payload.ts';
import { eraseEventRecord } from './log/erase-event-record.ts';
import { EVENT_LOG_SCHEMA } from './log/event-log-schema.ts';
import { findDraftIssue } from './log/find-draft-issue.ts';
import { findKeyRingIssue } from './log/find-key-ring-issue.ts';
import { getRowField } from './log/get-row-field.ts';
import {
  readAttachmentOf,
  readEnvelope,
  readEnvelopes,
  readPayloadOf,
} from './log/read-envelope.ts';
import { writeEventRecord } from './log/write-event-record.ts';
import { applyToProjections, forgetInProjections } from './projections/apply-to-projections.ts';
import { findAbsentProjection } from './projections/find-absent-projection.ts';
import { readProjectionLedger } from './projections/read-projection-ledger.ts';
import { syncAllProjections } from './projections/sync-all-projections.ts';
import { writeAbsentProjectionsStale } from './projections/write-absent-projections-stale.ts';
import type { EraseTarget, Eraser, EventLog, KeyRing, Projection } from './types.ts';

export interface EventLogOptions {
  readonly keyRing: KeyRing;
  readonly projections: readonly Projection[];
}

const RESERVED_PREFIX = 'events.';
const DEFAULT_LIMIT = 100;

export function openEventLog(options: EventLogOptions): EventLog {
  const keyRing = options.keyRing;
  const projections = [...options.projections];

  const listedKinds = new Set(projections.flatMap((projection) => projection.kinds));

  const log: EventLog = {
    schema: EVENT_LOG_SCHEMA,

    checkKeyRing: (sql) => {
      const row = sql.get('SELECT sealed FROM events_key_check WHERE id = 1');

      if (row === undefined) {
        return { kind: 'unbound' };
      }

      if (keyRing.check.matches(getRowField(row, 'sealed', 'blob'))) {
        return { kind: 'matched' };
      }

      return { kind: 'mismatched' };
    },

    bindKeyRing: (sql) => {
      const hasCheck = sql.get('SELECT id FROM events_key_check WHERE id = 1') !== undefined;

      // Keys with no check row mean a damaged file. Binding then would let a new root key seal
      // events beside keys it can never open.
      if (!hasCheck && sql.get('SELECT key_id FROM events_keys LIMIT 1') !== undefined) {
        throw new Error(
          'cannot bind: the log holds sealed keys but no key check, so it is damaged',
        );
      }

      const inserted = sql.run(
        'INSERT INTO events_key_check (id, sealed) VALUES (1, ?) ON CONFLICT (id) DO NOTHING',
        keyRing.check.seal(),
      );

      if (inserted.changes === 1) {
        return { kind: 'bound' };
      }

      return { kind: 'already-bound' };
    },

    append: (sql, draft) => {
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

      const keyRingIssue = findKeyRingIssue(log.checkKeyRing(sql));

      if (keyRingIssue !== undefined) {
        throw new Error(`cannot append ${draft.kind}: ${keyRingIssue}`);
      }

      // A savepoint keeps a failed append from leaving a key or a reference behind when the caller
      // catches the error and commits the rest of its transaction.
      const payload = buildStoredPayload(draft.payload);

      return sql.savepoint((inner) => {
        const envelope = writeEventRecord(inner, keyRing, {
          eventID: draft.eventID,
          seq: null,
          atMs: draft.atMs,
          actorID: draft.actorID,
          kind: draft.kind,
          subject: draft.subject,
          references: draft.references ?? [],
          open: draft.open ?? null,
          origin: 'native',
          content: {
            kind: 'present',
            payload,
            attachments: draft.attachments ?? [],
            keyID: null,
          },
        });

        applyToProjections(inner, projections, envelope, payload);
        writeAbsentProjectionsStale(inner, projections, envelope.kind);

        return envelope;
      });
    },

    erase: (sql, target, by) => {
      const keyRingIssue = findKeyRingIssue(log.checkKeyRing(sql));

      if (keyRingIssue !== undefined) {
        throw new Error(`cannot erase: ${keyRingIssue}`);
      }

      return sql.savepoint((inner) => {
        const matched = collectErasable(inner, target);

        // Opening each payload first refuses a damaged record before anything changes, so erasure
        // never deletes content it could not authenticate.
        for (const eventID of matched) {
          readPayloadOf(inner, keyRing, eventID);
        }

        const erasedKinds = matched.flatMap((eventID) => readEnvelope(inner, eventID)?.kind ?? []);
        const absent = findAbsentProjection(readProjectionLedger(inner), projections, erasedKinds);

        if (absent !== undefined) {
          throw new Error(
            `cannot erase: projection ${absent.owner}/${absent.name} read ${absent.kind} events and is not installed, so a copy may stay in its rows; install it, sync, and erase again`,
          );
        }

        for (const eventID of matched) {
          eraseEventRecord(inner, eventID, by.atMs);

          const envelope = readEnvelope(inner, eventID);

          if (envelope !== null) {
            forgetInProjections(inner, projections, envelope);
          }
        }

        if (matched.length > 0) {
          writeErasedEvent(
            inner,
            { keyRing, projections },
            { target, erasedEventIDs: matched, by },
          );
        }

        return { erasedEventIDs: matched };
      });
    },

    read: (sql, query) => {
      const afterSeq = query.afterSeq ?? 0;
      const limit = query.limit ?? DEFAULT_LIMIT;

      if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) {
        throw new Error('set afterSeq to a whole number of 0 or more');
      }

      if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new Error('set limit to a whole number of 1 or more');
      }

      return readEnvelopes(sql, {
        afterSeq,
        limit,
        subject: query.subject ?? null,
        kinds: null,
      });
    },

    readEvent: (sql, eventID) => readEnvelope(sql, eventID),
    readPayload: (sql, eventID) => readPayloadOf(sql, keyRing, eventID),
    readAttachment: (sql, attachmentID) => readAttachmentOf(sql, keyRing, attachmentID),
    syncProjections: (sql) => {
      const keyRingIssue = findKeyRingIssue(log.checkKeyRing(sql));

      if (keyRingIssue !== undefined) {
        throw new Error(`cannot sync projections: ${keyRingIssue}`);
      }

      return syncAllProjections(sql, keyRing, projections);
    },
  };

  registerLogInternals(log, { keyRing, projections });

  return log;
}

// Events not yet erased that the target names: one event, or a subject's events plus every event
// that copies from that subject. The log's own records are never erased.
function collectErasable(sql: Sql, target: EraseTarget): string[] {
  if ('eventID' in target) {
    return sql
      .all(
        'SELECT event_id FROM events_log WHERE event_id = ? AND erased = 0 AND kind <> ?',
        target.eventID,
        ERASED_KIND,
      )
      .map((row) => getRowField(row, 'event_id', 'text'));
  }

  return sql
    .all(
      `SELECT event_id FROM events_log
       WHERE erased = 0 AND kind <> ? AND (
         (subject_type = ? AND subject_id = ?)
         OR event_id IN (
           SELECT event_id FROM events_references WHERE role = 'copies' AND target_type = ? AND target_id = ?))
       ORDER BY seq`,
      ERASED_KIND,
      target.subject.type,
      target.subject.id,
      target.subject.type,
      target.subject.id,
    )
    .map((row) => getRowField(row, 'event_id', 'text'));
}

interface ErasedEventWriter {
  readonly keyRing: KeyRing;
  readonly projections: readonly Projection[];
}

interface Erasure {
  readonly target: EraseTarget;
  readonly erasedEventIDs: readonly string[];
  readonly by: Eraser;
}

function writeErasedEvent(sql: Sql, writer: ErasedEventWriter, erasure: Erasure): void {
  const firstID = erasure.erasedEventIDs.at(0) ?? '';

  const subject =
    'subject' in erasure.target ? erasure.target.subject : readEnvelope(sql, firstID)?.subject;

  if (subject === undefined) {
    throw new Error('an erased event vanished before its record was written');
  }

  const envelope = writeEventRecord(sql, writer.keyRing, {
    eventID: crypto.randomUUID(),
    seq: null,
    atMs: erasure.by.atMs,
    actorID: erasure.by.actorID,
    kind: ERASED_KIND,
    subject,
    references: erasure.erasedEventIDs.map((eventID) => ({
      role: 'erases',
      target: { type: 'event', id: eventID },
    })),
    open: {
      count: erasure.erasedEventIDs.length,
      target: 'subject' in erasure.target ? 'subject' : 'event',
    },
    origin: 'native',
    content: { kind: 'present', payload: {}, attachments: [], keyID: null },
  });

  applyToProjections(sql, writer.projections, envelope, {});
}
