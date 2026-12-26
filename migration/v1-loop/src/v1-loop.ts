import { AGENT_THREAD_TYPE } from '@heynixie/agent/import';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation/import';
import type { EventEnvelope, EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import type { ReadTransaction } from '@heynixie/storage';
import { THREAD_KINDS } from '@heynixie/threads/import';
import type {
  FeatureImporter,
  Mismatch,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { buildLoopEvents } from './build-loop-events.ts';
import { collectExpectedLoop } from './collect-expected-loop.ts';
import type { ExpectedLoop, V1ThreadRow } from './collect-expected-loop.ts';
import { collectLoopMismatches } from './collect-loop-mismatches.ts';
import type { FoundLoopEvent } from './collect-loop-mismatches.ts';
import { SUMMARY_V1_KIND, collectLoopPlan } from './collect-loop-plan.ts';
import type { HistoryEvent, ImportedMessage, LoopPlan } from './types.ts';

// Carries the v1 conversation's place and newest summary into the loop, after the conversation
// importer. run plans from the imported history; verify plans from v1's rows, so a run that
// misread the staged events can't agree with itself.
export function v1Loop(): FeatureImporter {
  return {
    name: 'loop',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source, target) => runLoopImport(target),
    verify: (source, target) => readMismatches(source, target),
  };
}

async function runLoopImport(target: StagedStore) {
  const plan = await target.read(async (tx, log) => {
    const read = await readStagedEvents(tx, log);

    return collectLoopPlan(read.history, read.messages);
  });

  const records = buildLoopEvents(plan, {
    threadID: CONVERSATION_THREAD_ID,
    systemID: target.actors.systemID,
    newID: () => crypto.randomUUID(),
  });

  const result = await target.write((tx, log) => importEvents(tx, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported loop event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'agent.summaries': plan.summary === null ? 0 : 1,
      'agent.cursors': records.filter((record) => record.clear?.['messageID'] !== undefined).length,
    },
    excluded: [],

    // The loop reads only the imported history, so it claims no table to account for.
    accounted: {},
  };
}

interface StagedEvents {
  readonly history: HistoryEvent[];
  readonly messages: ImportedMessage[];
}

const HISTORY_PREFIX = 'history.';
const HISTORY_THREAD_TYPE = 'history.thread';

// v1's name for the conversation's thread, which its records carry.
const V1_CONVERSATION_THREAD = 'conversation';

// The conversation thread's imported history and the messages the conversation importer wrote. A
// message written later, such as one the conversion window posts, is no v1 message.
async function readStagedEvents(tx: ReadTransaction, log: EventLog): Promise<StagedEvents> {
  const read: StagedEvents = { history: [], messages: [] };

  for await (const envelope of readAllEvents(tx, log)) {
    if (envelope.origin !== 'imported') {
      continue;
    }

    // The user's messages and the tasks' import as delivered, and the assistant's as said.
    if (envelope.kind === THREAD_KINDS.delivered || envelope.kind === THREAD_KINDS.said) {
      read.messages.push({ messageID: envelope.subject.id, atMs: envelope.atMs });
    } else if (
      envelope.kind.startsWith(HISTORY_PREFIX) &&
      envelope.subject.type === HISTORY_THREAD_TYPE &&
      envelope.subject.id === V1_CONVERSATION_THREAD
    ) {
      const v1Kind = envelope.kind.slice(HISTORY_PREFIX.length);

      read.history.push({
        eventID: envelope.eventID,
        v1Sequence: pickV1Sequence(envelope.clear, envelope.eventID),
        atMs: envelope.atMs,
        v1Kind,
        content:
          envelope.payload.kind === 'erased'
            ? { kind: 'erased' }
            : await readSummary(tx, log, envelope.eventID, v1Kind),
      });
    }
  }

  return read;
}

const PAGE_SIZE = 1000;

async function* readAllEvents(tx: ReadTransaction, log: EventLog): AsyncGenerator<EventEnvelope> {
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: PAGE_SIZE });

    yield* page;
    const last = page.at(-1);

    if (last === undefined) {
      return;
    }

    afterSeq = last.seq;
  }
}

function pickV1Sequence(clear: JsonObject, eventID: string): number {
  const v1 = clear['v1'];
  const sequence = isJsonObject(v1) ? v1['sequence'] : null;

  if (typeof sequence !== 'number') {
    throw new TypeError(`history event ${eventID} names no v1 sequence`);
  }

  return sequence;
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Opens only a summary's content: the plan reads no other kind's words.
async function readSummary(
  tx: ReadTransaction,
  log: EventLog,
  eventID: string,
  v1Kind: string,
): Promise<HistoryEvent['content']> {
  if (v1Kind !== SUMMARY_V1_KIND) {
    return { kind: 'present', payload: null };
  }

  const opened = await log.readPayload(tx, eventID);

  return opened.kind === 'present'
    ? { kind: 'present', payload: opened.payload }
    : { kind: 'erased' };
}

// The loop events v1's own rows call for, against those on the conversation's loop thread. The
// expected summary's words come from its history event, found by its v1 sequence.
function readMismatches(source: V1Source, target: StagedStore): Promise<Mismatch[]> {
  const expected = collectExpectedLoop(readThreadRows(source));

  return target.read(async (tx, log) => {
    const plan = await readExpectedPlan(tx, log, target, expected);

    const records = buildLoopEvents(plan, {
      threadID: CONVERSATION_THREAD_ID,
      systemID: target.actors.systemID,
      newID: () => '',
    });

    const found = await readFoundEvents(tx, log);

    return collectLoopMismatches(records, found);
  });
}

function readThreadRows(source: V1Source): V1ThreadRow[] {
  return source
    .all(
      'SELECT sequence, recorded_at, kind, payload FROM records WHERE thread = ? ORDER BY sequence',
      V1_CONVERSATION_THREAD,
    )
    .map((row) => parseThreadRow(row));
}

function parseThreadRow(row: unknown): V1ThreadRow {
  const value = isRecord(row) ? row : {};
  const sequence = value['sequence'];
  const recordedAtMs = value['recorded_at'];
  const kind = value['kind'];
  const payload = value['payload'];

  if (
    typeof sequence !== 'number' ||
    typeof recordedAtMs !== 'number' ||
    typeof kind !== 'string' ||
    typeof payload !== 'string'
  ) {
    throw new TypeError('a v1 records row on the conversation thread has another shape');
  }

  return { sequence, recordedAtMs, kind, payload };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readExpectedPlan(
  tx: ReadTransaction,
  log: EventLog,
  target: StagedStore,
  expected: ExpectedLoop,
): Promise<LoopPlan> {
  const last =
    expected.last === null
      ? null
      : { messageID: target.eventIDOf(expected.last.sequence), atMs: expected.last.atMs };

  const summary = expected.summary;

  if (summary === null) {
    return { summary: null, last };
  }

  const eventID = target.eventIDOf(summary.sequence);

  const opened = await log.readPayload(tx, eventID);

  const text = opened.kind === 'present' ? pickObject(opened.payload['fields'])['text'] : null;

  // v1 dropped its summaries whenever the owner forgot a record, so a forgotten one expects none.
  if (typeof text !== 'string') {
    return { summary: null, last };
  }

  return {
    summary: {
      text,
      atMs: summary.atMs,
      throughMessageID:
        summary.through === null ? null : target.eventIDOf(summary.through.sequence),
      eventID,
    },
    last,
  };
}

function pickObject(value: unknown): JsonObject {
  return isJsonObject(value) ? value : {};
}

async function readFoundEvents(tx: ReadTransaction, log: EventLog): Promise<FoundLoopEvent[]> {
  const found: FoundLoopEvent[] = [];

  for await (const envelope of readAllEvents(tx, log)) {
    if (
      envelope.subject.type !== AGENT_THREAD_TYPE ||
      envelope.subject.id !== CONVERSATION_THREAD_ID
    ) {
      continue;
    }

    const opened = await log.readPayload(tx, envelope.eventID);

    found.push({
      atMs: envelope.atMs,
      actorID: envelope.actorID,
      kind: envelope.kind,
      clear: envelope.clear,
      references: envelope.references,
      payload: opened.kind === 'present' ? opened.payload : null,
    });
  }

  return found;
}
