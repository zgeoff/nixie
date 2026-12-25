import type { JsonObject, JsonValue, Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { v1RecordKinds } from '../source/v1-record-kinds.ts';
import type { V1Record } from '../types.ts';
import type { KeyState } from './collect-key-states.ts';

// The sealed content of one readable v1 record, opened: its erasable fields and its attachments in
// position order.
export interface OpenedRecord {
  readonly fields: JsonObject | null;
  readonly attachments: readonly Uint8Array[];
}

interface HistoryActors {
  readonly ownerID: string;
  readonly assistantID: string;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

// Keeps a v1 key ID as the event ID when it is a UUID that names exactly one record, so the event
// keeps the identity v1 gave its content; every other record gets a fresh ID.
export function pickEventIDs(
  records: readonly V1Record[],
  newID: () => string,
): ReadonlyMap<number, string> {
  const uses = new Map<string, number>();

  for (const record of records) {
    if (record.keyID !== null) {
      uses.set(record.keyID, (uses.get(record.keyID) ?? 0) + 1);
    }
  }

  return new Map(
    records.map((record) => [
      record.sequence,
      record.keyID !== null && uuidPattern.test(record.keyID) && uses.get(record.keyID) === 1
        ? record.keyID
        : newID(),
    ]),
  );
}

export interface HistoryInputs {
  readonly records: readonly V1Record[];
  readonly eventIDs: ReadonlyMap<number, string>;

  // References a feature importer adds to a record's event, by v1 sequence.
  readonly extraReferences: ReadonlyMap<number, readonly Reference[]>;

  // All that a feature importer keeps of a record's content, by v1 sequence.
  readonly payloads: ReadonlyMap<number, JsonObject>;
  readonly keyStates: ReadonlyMap<number, KeyState>;
  readonly opened: ReadonlyMap<number, OpenedRecord>;
  readonly actors: HistoryActors;
}

// A kind no supported v1 release registers keeps its place as inert history, with its v1 kind in
// the clear part, so nothing replays it as a feature event.
const unrecognisedKind = 'history.unrecognised';

export function buildHistoryImports(inputs: HistoryInputs): ImportRecord[] {
  return inputs.records.map((record) => {
    const eventID = getEventID(inputs.eventIDs, record.sequence);

    const base = {
      eventID,
      seq: record.sequence,
      atMs: record.recordedAtMs,
      actorID: pickActorID(record, inputs.actors),
      kind: v1RecordKinds.has(record.kind) ? `history.${record.kind}` : unrecognisedKind,
      subject:
        record.thread === null
          ? { type: 'history.record', id: eventID }
          : { type: 'history.thread', id: record.thread },
      references: [
        ...(record.parent === null
          ? []
          : [
              {
                role: 'parent',
                target: { type: 'event', id: getEventID(inputs.eventIDs, record.parent) },
              },
            ]),
        ...(inputs.extraReferences.get(record.sequence) ?? []),
      ],
      clear: buildClearPart(record),
    };

    const state =
      inputs.keyStates.get(record.sequence) ?? (record.keyID === null ? null : undefined);

    if (state === null || state?.kind === 'present') {
      const kept = inputs.payloads.get(record.sequence);
      const opened = kept === undefined ? inputs.opened.get(record.sequence) : undefined;
      const content = opened ?? { fields: null, attachments: [] };

      return {
        ...base,
        content: {
          kind: 'present',
          payload:
            kept === undefined ? buildSealedPayload(record, content.fields) : { payload: kept },
          attachments: content.attachments.map((bytes, position) => ({
            attachmentID: `${eventID}:${String(position)}`,
            bytes,
          })),
          ...(eventID === record.keyID ? { keyID: record.keyID } : {}),
        },
      };
    }

    if (state?.kind === 'forgotten') {
      return { ...base, content: { kind: 'erased', erasedAtMs: state.erasedAtMs } };
    }

    // The clear part says which, so no reader takes routine cleanup for lost data.
    if (state?.kind === 'lost' || state?.kind === 'discarded') {
      return {
        ...base,
        clear: buildClearPart(record, state.kind),
        content: { kind: 'erased', erasedAtMs: null },
      };
    }

    throw new Error(
      `record ${String(record.sequence)} has a contradicted key; the source check must refuse it first`,
    );
  });
}

function getEventID(eventIDs: ReadonlyMap<number, string>, sequence: number): string {
  const eventID = eventIDs.get(sequence);

  if (eventID === undefined) {
    throw new Error(`record ${String(sequence)} has no event ID`);
  }

  return eventID;
}

export const historySystemActorID = 'system/history';

function pickActorID(record: V1Record, actors: HistoryActors): string {
  if (record.contentSource === 'owner') {
    return actors.ownerID;
  }

  if (record.kind.startsWith('model.') || record.kind.startsWith('tool_')) {
    return actors.assistantID;
  }

  return historySystemActorID;
}

// Only structural v1 columns stay readable without the root key: IDs, hashes, versions and fixed
// codes. v1's payload and decision columns can carry user text, such as a destination or a reason,
// and its action hash is a plain hash of a tool's input that would confirm a guess.
function buildClearPart(record: V1Record, keyGone?: 'lost' | 'discarded'): JsonObject {
  const v1: Record<string, JsonValue> = {
    sequence: record.sequence,
    kind: record.kind,
    snapshotHash: record.snapshotHash,
    ...(keyGone === undefined ? {} : { keyGone }),
  };

  const optional: Record<string, string | null> = {
    stepKey: record.stepKey,
    contentSource: record.contentSource,
    promptCause: record.promptCause,
    personaVersion: record.personaVersion,
    jobVersion: record.jobVersion,
    proposalID: record.proposalID,
    approvalID: record.approvalID,
    keyID: record.keyID,
  };

  for (const [name, value] of Object.entries(optional)) {
    if (value !== null) {
      v1[name] = value;
    }
  }

  return { v1 };
}

// The sealed payload holds the opened v1 content, v1's plain payload, its decision and its action
// hash. An erased event has no sealed payload, so an erased record keeps none of them.
function buildSealedPayload(record: V1Record, fields: JsonObject | null): JsonObject {
  return {
    ...(fields === null ? {} : { fields }),
    payload: parseJsonObject(record.payload),
    ...(record.decision === null ? {} : { decision: parseJsonObject(record.decision) }),
    ...(record.actionHash === null ? {} : { actionHash: record.actionHash }),
  };
}

function parseJsonObject(text: string): JsonObject {
  const parsed: unknown = JSON.parse(text);

  if (!isJsonObject(parsed)) {
    throw new Error('a v1 JSON column is not an object; the source check must refuse it first');
  }

  return parsed;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
