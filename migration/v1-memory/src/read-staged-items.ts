import type { EventEnvelope, EventLog, SubjectState } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { isRecord } from '@zgeoff/std';
import type { Gone } from './types.ts';

export interface StagedVersion {
  readonly version: number;
  readonly isErased: boolean;

  // why an erased version's text is gone when v1 lost or discarded its key, else null
  readonly keyGone: Exclude<Gone, 'forgotten'> | null;
  readonly text: string | null;
  readonly gist: string | null;
  readonly topic: string | null;
  readonly triggers: readonly string[] | null;
  readonly subject: unknown;
  readonly provenance: unknown;
  readonly untilMs: unknown;

  // the state of each cited source in the staged log
  readonly sourceStates: readonly SubjectState[];
}

export interface StagedItem {
  readonly itemID: string;
  readonly shortID: string | null;
  readonly versions: readonly StagedVersion[];
  readonly isPinned: boolean;
  readonly isRetired: boolean;
}

// Each named item's events, read back through the log as any reader sees them.
export async function readStagedItems(
  tx: ReadTransaction,
  log: EventLog,
  itemIDs: readonly string[],
): Promise<readonly StagedItem[]> {
  const staged: StagedItem[] = [];

  for (const itemID of itemIDs) {
    const envelopes = await readItemEvents(tx, log, itemID);
    const stagedItem = await readStagedItem(tx, log, itemID, envelopes);

    staged.push(stagedItem);
  }

  return staged;
}

const ITEM_TYPE = 'memory.item';
const PAGE_SIZE = 500;

async function readItemEvents(
  tx: ReadTransaction,
  log: EventLog,
  itemID: string,
): Promise<readonly EventEnvelope[]> {
  const events: EventEnvelope[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, {
      subject: { type: ITEM_TYPE, id: itemID },
      afterSeq,
      limit: PAGE_SIZE,
    });

    events.push(...page);

    const last = page.at(-1);

    if (last === undefined || page.length < PAGE_SIZE) {
      return events;
    }

    afterSeq = last.seq;
  }
}

async function readStagedItem(
  tx: ReadTransaction,
  log: EventLog,
  itemID: string,
  envelopes: readonly EventEnvelope[],
): Promise<StagedItem> {
  const versions: StagedVersion[] = [];
  let shortID: string | null = null;
  let isPinned = false;
  let isRetired = false;

  for (const envelope of envelopes) {
    if (envelope.kind === 'memory.item-written' || envelope.kind === 'memory.item-edited') {
      shortID = envelope.kind === 'memory.item-written' ? envelope.shortID : shortID;

      const version = await readStagedVersion(tx, log, envelope);

      versions.push(version);
    } else if (envelope.kind === 'memory.item-flagged') {
      isPinned = true;
    } else if (envelope.kind === 'memory.item-retired') {
      isRetired = true;
    }
  }

  return { itemID, shortID, versions, isPinned, isRetired };
}

async function readStagedVersion(
  tx: ReadTransaction,
  log: EventLog,
  envelope: EventEnvelope,
): Promise<StagedVersion> {
  const sourceStates: SubjectState[] = [];

  for (const reference of envelope.references) {
    if (reference.role === 'cites') {
      const state = await log.readSubjectState(tx, reference.target);

      sourceStates.push(state);
    }
  }

  const isErased = envelope.payload.kind === 'erased';
  const read = isErased ? null : await log.readPayload(tx, envelope.eventID);

  const body =
    read?.kind === 'present' && isRecord(read.payload['body']) ? read.payload['body'] : {};

  const clear = isRecord(envelope.clear['memory']) ? envelope.clear['memory'] : {};
  const v1 = isRecord(envelope.clear['v1']) ? envelope.clear['v1'] : {};
  const keyGone = v1['keyGone'];
  const triggers = body['triggers'];

  return {
    version: readVersion(envelope),
    isErased,
    keyGone: keyGone === 'lost' || keyGone === 'discarded' || keyGone === 'purged' ? keyGone : null,
    text: readString(body['text']),
    gist: readString(body['gist']),
    topic: readString(body['topic']),
    triggers:
      Array.isArray(triggers) && triggers.every((trigger) => typeof trigger === 'string')
        ? triggers
        : null,
    subject: clear['subject'],
    provenance: clear['provenance'],
    untilMs: clear['untilMs'],
    sourceStates,
  };
}

function readVersion(envelope: EventEnvelope): number {
  const versions = envelope.clear['versions'];

  const version: unknown =
    typeof versions === 'object' && versions !== null ? Reflect.get(versions, 'version') : null;

  if (typeof version !== 'number') {
    throw new TypeError(`memory event ${envelope.eventID} names no version`);
  }

  return version;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}
