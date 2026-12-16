import { POSTED_KIND } from '@heynixie/conversation';
import type { EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { LOOP_KINDS, THREAD_SUBJECT_TYPE } from '@heynixie/model-loop';
import type { Sql } from '@heynixie/storage';
import type { FeatureImporter, Mismatch, StagedStore } from '@heynixie/v1-import/extension';
import { CONVERSATION_THREAD_ID, buildLoopEvents } from './build-loop-events.ts';
import { SUMMARY_V1_KIND, collectLoopPlan } from './collect-loop-plan.ts';
import type { HistoryEvent, ImportedMessage, LoopPlan } from './types.ts';

// Carries the v1 conversation's place and newest summary into the loop, so no old message starts a
// turn. It runs after the conversation importer, reads only the imported history and messages,
// claims no v1 table, and writes only events.
export function v1Loop(): FeatureImporter {
  return {
    name: 'loop',
    tables: [],
    check: () => Promise.resolve([]),
    run: (_source, target) => Promise.resolve(runLoopImport(target)),
    verify: (_source, target) => Promise.resolve(readMismatches(target)),
  };
}

function runLoopImport(target: StagedStore) {
  const plan = readPlan(target);

  const records = buildLoopEvents(plan, {
    systemID: target.actors.systemID,
    newID: () => crypto.randomUUID(),
  });

  const result = target.transaction((sql, log) => importEvents(sql, log, records));

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported loop event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      'loop.summaries': plan.summary === null ? 0 : 1,
      'loop.cursors': records.filter((record) => record.kind === LOOP_KINDS.cursor).length,
    },
    excluded: [],
  };
}

function readPlan(target: StagedStore): LoopPlan {
  return target.transaction((sql, log) => {
    const read = readStagedEvents(sql, log);

    return collectLoopPlan(read.history, read.messages);
  });
}

const pageSize = 1000;
const historyPrefix = 'history.';

interface StagedEvents {
  readonly history: HistoryEvent[];
  readonly messages: ImportedMessage[];
  readonly loopKinds: string[];
}

// The conversation thread's history, the messages the conversation importer wrote, and the loop
// events already on the conversation's loop thread.
function readStagedEvents(sql: Sql, log: EventLog): StagedEvents {
  const read: StagedEvents = { history: [], messages: [], loopKinds: [] };
  let afterSeq = 0;

  for (;;) {
    const page = log.read(sql, { afterSeq, limit: pageSize });

    for (const envelope of page) {
      if (envelope.kind === POSTED_KIND) {
        read.messages.push({ messageID: envelope.subject.id, atMs: envelope.atMs });
      } else if (
        envelope.subject.type === THREAD_SUBJECT_TYPE &&
        envelope.subject.id === CONVERSATION_THREAD_ID
      ) {
        read.loopKinds.push(envelope.kind);
      } else if (
        envelope.kind.startsWith(historyPrefix) &&
        envelope.subject.type === 'thread' &&
        envelope.subject.id === CONVERSATION_THREAD_ID
      ) {
        const v1Kind = envelope.kind.slice(historyPrefix.length);

        read.history.push({
          eventID: envelope.eventID,
          v1Sequence: pickV1Sequence(envelope.open, envelope.eventID),
          atMs: envelope.atMs,
          v1Kind,
          content:
            envelope.payload.kind === 'erased'
              ? { kind: 'erased' }
              : readSummary(sql, log, envelope.eventID, v1Kind),
        });
      }
    }

    const last = page.at(-1);

    if (last === undefined) {
      return read;
    }

    afterSeq = last.seq;
  }
}

function pickV1Sequence(open: JsonObject | null, eventID: string): number {
  const v1 = open?.['v1'];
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
function readSummary(
  sql: Sql,
  log: EventLog,
  eventID: string,
  v1Kind: string,
): HistoryEvent['content'] {
  if (v1Kind !== SUMMARY_V1_KIND) {
    return { kind: 'present', payload: null };
  }

  const opened = log.readPayload(sql, eventID);

  return opened.kind === 'present'
    ? { kind: 'present', payload: opened.payload }
    : { kind: 'erased' };
}

// The loop events the plan expects, by kind, against those in the store.
function readMismatches(target: StagedStore): Mismatch[] {
  return target.transaction((sql, log) => {
    const read = readStagedEvents(sql, log);
    const plan = collectLoopPlan(read.history, read.messages);

    const expected = buildLoopEvents(plan, { systemID: '', newID: () => '' }).map(
      (record) => record.kind,
    );

    const found = read.loopKinds;

    return expected.join(',') === found.join(',')
      ? []
      : [
          {
            what: 'loop',
            detail: `expected loop events ${expected.join(', ') || 'none'}, found ${found.join(', ') || 'none'}`,
          },
        ];
  });
}
