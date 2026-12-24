import { ERASED_KIND } from '@heynixie/events';
import invariant from 'tiny-invariant';
import { buildTextDigest } from '../act/build-text-digest.ts';
import { freezeDeep } from '../act/freeze-deep.ts';
import { readEndedActions } from '../act/read-ended-actions.ts';
import { readIntactEnvelopes } from '../act/read-intact-envelopes.ts';
import { readLastCredited } from '../act/read-last-credited.ts';
import { readOpenActionCounts } from '../act/read-open-action-counts.ts';
import { readPrivateOpenedAtMs } from '../act/read-private-opened-at-ms.ts';
import type { OwnAction } from '../act/types.ts';
import type {
  AttachmentOpened,
  DerivedRead,
  EventEnvelope,
  PayloadOpened,
  PayloadRead,
  ReadTransaction,
  Reference,
  SubjectRef,
} from '../core-tier/types.ts';
import { EVERYTHING } from '../holds/constants.ts';
import { readCauseState } from '../holds/read-cause-state.ts';
import { readPastHolds } from '../holds/read-past-holds.ts';
import type { StoreHold } from '../holds/types.ts';
import type { FeatureTxScope } from '../kernel-parts.ts';
import { KERNEL_OWNER } from '../schema/kernel-owner.ts';
import type { AnyScope, ReadTx } from '../types.ts';
import { buildKernelReadTx } from './build-kernel-write-tx.ts';

// A feature reads its own tables and opens only its own events' payloads; it changes its tables
// only by appending its own events, so its projections write them in this same transaction.
export function buildFeatureReadTx(tx: ReadTransaction, scope: FeatureTxScope): ReadTx<AnyScope> {
  return {
    db: scope.owner.toTables(tx),
    nowMs: scope.nowMs,
    fingerprint: (value) => buildTextDigest(scope.fingerprint, scope.feature, value),
    readPayload: (eventID) => openPayload(tx, scope, eventID),
    readPayloads: (eventIDs) => openPayloads(tx, scope, eventIDs),
    readAttachment: (eventID, attachmentID) => openAttachment(tx, scope, eventID, attachmentID),
    readIsErased: (subject, afterSeq) => scope.log.readIsErased(tx, subject, afterSeq),
    readHeadSeq: () => scope.log.readHeadSeq(tx),
    readLastForgetSeq: () => scope.log.readLastForgetSeq(tx),
    readIsWhole: (projections) => scope.log.readIsWhole(tx, scope.feature, projections),
    readExpired: (eventIDs) => readExpired(tx, scope, eventIDs),
    readSubjectState: (subject) => scope.log.readSubjectState(tx, subject),
    derived: { read: (eventID, name) => readOwnDerived(tx, scope, eventID, name) },
    readOpenQuestions: (about) => {
      if ('uses' in about) {
        const used = about.uses;

        invariant(
          used.type.startsWith(`${scope.feature}.`),
          `${scope.feature} may read only the questions about what it owns, not ${used.type}'s`,
        );

        return scope.readOpenQuestions(tx, { uses: used });
      }

      invariant(
        about.type.startsWith(`${scope.feature}.`) ||
          scope.cause.some((named) => named.type === about.type && named.id === about.id),
        `${scope.feature} may read only the questions its own subjects or its action's cause caused, not ${about.type}'s`,
      );

      return scope.readOpenQuestions(tx, about);
    },
    readPrivateOpenedAtMs: (subject) => {
      invariant(
        subject.type.startsWith(`${scope.feature}.`),
        `${scope.feature} may ask only about what it owns, not ${subject.type}`,
      );

      return readPrivateOpenedAtMs(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
        subject,
      );
    },
    readOwnActions: (operation, options) => readOwnActions(tx, scope, operation, options.limit),
    readHolds: () => readOwnHolds(tx, scope),
    readCauseState: (cause) =>
      readCauseState(buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }), cause),
    readPastHolds: (cause, afterMs) =>
      readPastHolds(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
        cause,
        afterMs,
      ),
    readLastCredited: (subjects) => {
      const foreign = subjects.find((subject) => !subject.type.startsWith(`${scope.feature}.`));

      if (foreign !== undefined) {
        throw new Error(
          `${scope.feature} may not read when a ${foreign.type} last decided, which another owner holds`,
        );
      }

      return readLastCredited(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
        subjects,
      );
    },
    readOpenActionCounts: (subjectType) => {
      if (!subjectType.startsWith(`${scope.feature}.`)) {
        throw new Error(
          `${scope.feature} may not count the actions of each ${subjectType}, which another owner holds`,
        );
      }

      return readOpenActionCounts(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
        subjectType,
      );
    },
    readEndedActions: (cause) => {
      const own = { type: cause.type, id: cause.id };

      if (!own.type.startsWith(`${scope.feature}.`)) {
        throw new Error(
          `${scope.feature} may not read the actions of a ${own.type}, which another owner holds`,
        );
      }

      return readEndedActions(
        buildKernelReadTx(tx, { owner: KERNEL_OWNER, nowMs: scope.nowMs }),
        own,
      );
    },
    wired: scope.wireRead(tx),
  };
}

async function openPayload(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventID: string,
): Promise<PayloadOpened> {
  const opened = await openPayloads(tx, scope, [eventID]);

  const payload = opened.get(eventID);

  invariant(payload !== undefined, 'a batch holds an entry for each ID it was given');

  return payload;
}

async function openPayloads(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventIDs: readonly string[],
): Promise<ReadonlyMap<string, PayloadOpened>> {
  if (eventIDs.length === 0) {
    return new Map();
  }

  // A damaged envelope can't say who owns its event, which then reads as damaged and shows nothing.
  const found = await readIntactEnvelopes(scope.log, tx, eventIDs);

  const damagedIDs = new Set(found.damagedIDs);

  takeOwned(
    scope,
    new Map(found.envelopes.map((envelope) => [envelope.eventID, envelope])),
    eventIDs.filter((eventID) => !damagedIDs.has(eventID)),
  );

  const reads = await scope.log.readPayloads(tx, eventIDs);

  return new Map(
    [...reads].map(([eventID, read]) => [
      eventID,
      damagedIDs.has(eventID)
        ? { kind: 'damaged', detail: `the record of ${eventID} could not be opened` }
        : toPayloadOpened(eventID, read),
    ]),
  );
}

function takeOwned(
  scope: FeatureTxScope,
  envelopes: ReadonlyMap<string, EventEnvelope>,
  eventIDs: readonly string[],
): EventEnvelope[] {
  const owned = eventIDs.map((eventID) => getOwnEnvelope(scope, envelopes, eventID));

  for (const envelope of owned) {
    scope.reads?.push(envelope.subject, ...collectCopied(envelope.references));
  }

  return owned;
}

function getOwnEnvelope(
  scope: FeatureTxScope,
  envelopes: ReadonlyMap<string, EventEnvelope>,
  eventID: string,
): EventEnvelope {
  const envelope = envelopes.get(eventID);

  if (envelope === undefined) {
    throw new Error(`${scope.feature} read the event ${eventID}, which the log does not hold`);
  }

  if (envelope.kind !== ERASED_KIND && !envelope.kind.startsWith(`${scope.feature}.`)) {
    throw new Error(
      `${scope.feature} may not read the event ${eventID}, which another owner holds`,
    );
  }

  return envelope;
}

function toPayloadOpened(eventID: string, read: PayloadRead): PayloadOpened {
  if (read.kind === 'present') {
    return { kind: 'present', payload: freezeDeep(read.payload) };
  }

  if (read.kind === 'erased') {
    return { kind: 'erased', why: read.why };
  }

  return {
    kind: 'damaged',
    detail: read.kind === 'missing' ? `the payload of ${eventID} is missing` : read.detail,
  };
}

// An event that copies or quotes a subject repeats its words, so reading or writing the event counts
// the subject too, and a result can name it as a source.
export function collectCopied(references: readonly Reference[]): SubjectRef[] {
  return references
    .filter((reference) => reference.role === 'copies' || reference.role === 'quotes')
    .map((reference) => ({ type: reference.target.type, id: reference.target.id }));
}

async function openAttachment(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventID: string,
  attachmentID: string,
): Promise<AttachmentOpened> {
  const [envelope] = await readOwnEnvelopes(tx, scope, [eventID]);

  invariant(envelope !== undefined, 'a batch holds an envelope for each ID it was given');

  if (envelope.payload.kind === 'erased') {
    return { kind: 'erased' };
  }

  if (!envelope.attachments.some((attachment) => attachment.attachmentID === attachmentID)) {
    throw new Error(`the attachment ${attachmentID} does not belong to the event ${eventID}`);
  }

  const read = await scope.log.readAttachment(tx, attachmentID);

  if (read.kind === 'present') {
    return read;
  }

  return {
    kind: 'damaged',
    detail: read.kind === 'missing' ? `the attachment ${attachmentID} is missing` : read.detail,
  };
}

// One envelope for each ID given, in that order. Throws, and counts no source as read, unless the
// feature owns them all.
async function readOwnEnvelopes(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventIDs: readonly string[],
): Promise<EventEnvelope[]> {
  const envelopes = await scope.log.readEnvelopes(tx, eventIDs);

  return takeOwned(scope, envelopes, eventIDs);
}

async function readExpired(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventIDs: readonly string[],
): Promise<ReadonlySet<string>> {
  if (eventIDs.length === 0) {
    return new Set();
  }

  const envelopes = await readOwnEnvelopes(tx, scope, eventIDs);

  return new Set(
    envelopes
      .filter((event) => event.payload.kind === 'erased' && event.payload.why === 'expiry')
      .map((envelope) => envelope.eventID),
  );
}

async function readOwnDerived(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventID: string,
  name: string,
): Promise<DerivedRead> {
  await refuseForeignSource(tx, scope, eventID);

  return scope.log.derived.read(tx, eventID, name);
}

// An action's input carries words its sources gave it, so reading it counts what the action drew
// on as read, and a forget that erases the input erases the reader's result too.
async function readOwnActions(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  operation: string,
  limit: number,
): Promise<readonly OwnAction[]> {
  if (!operation.startsWith(`${scope.feature}.`)) {
    throw new Error(
      `${scope.feature} may not read the actions of ${operation}, which another owner holds`,
    );
  }

  const read = await scope.readActions(tx, { operation, limit });

  scope.reads?.push(...read.drawnOn);

  return read.actions;
}

// A hold's reason is its owner's words, so a feature sees only the holds on all of nixie and those
// on its own subjects.
async function readOwnHolds(
  tx: ReadTransaction,
  scope: FeatureTxScope,
): Promise<readonly StoreHold[]> {
  const holds = await scope.readHolds(tx);

  return holds.filter(
    (hold) =>
      hold.subject.type === EVERYTHING.type || hold.subject.type.startsWith(`${scope.feature}.`),
  );
}

// Derived bytes carry their source's words, so using them counts as reading the source. A source
// the log lacks or erased passes, so the log answers that it is missing.
export async function refuseForeignSource(
  tx: ReadTransaction,
  scope: FeatureTxScope,
  eventID: string,
): Promise<void> {
  const envelope = await scope.log.readEnvelope(tx, eventID);

  if (envelope === null || envelope.kind === ERASED_KIND) {
    return;
  }

  if (!envelope.kind.startsWith(`${scope.feature}.`)) {
    throw new Error(
      `${scope.feature} may not use what is derived from the event ${eventID}, which another owner holds`,
    );
  }

  scope.reads?.push(envelope.subject, ...collectCopied(envelope.references));
}
