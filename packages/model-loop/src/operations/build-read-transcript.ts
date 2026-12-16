import { operation } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import { readPayloads } from '../turn/read-payloads.ts';
import { toJsonObject } from '../turn/to-json-object.ts';
import type { Opened } from '../turn/types.ts';
import type { TranscriptEntry, TranscriptInput } from '../types.ts';
import { collectPrivateRecords } from './collect-private-records.ts';
import { parseThreadID } from './parse-thread-id.ts';

const DEFAULT_LIMIT = 200;

// The newest records of one thread, with their words, so the owner can see what the assistant
// read, called and answered, and why a turn ended. Words a tool marked private read as null.
export function buildReadTranscript() {
  return operation<TranscriptInput, readonly TranscriptEntry[]>({
    parse(input) {
      const parsed = parseThreadID(input);

      if (parsed.kind === 'invalid') {
        return parsed;
      }

      const limit = isRecord(input) ? input['limit'] : undefined;

      if (
        limit !== undefined &&
        (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1)
      ) {
        return { kind: 'invalid', issue: 'set limit to a whole number above 0' };
      }

      return {
        kind: 'valid',
        input: { threadID: parsed.input, ...(limit === undefined ? {} : { limit }) },
      };
    },
    run(tx, input) {
      const all = readThreadRecords(tx, input.threadID);
      const records = all.slice(-(input.limit ?? DEFAULT_LIMIT));
      const payloads = readPayloads(tx, records);
      const hidden = tx.actor.role === 'assistant' ? new Set() : collectPrivateRecords(all);

      return records.map((record) => {
        const opened = hidden.has(record.eventID) ? undefined : payloads.get(record.eventID);

        return toEntry(record, opened);
      });
    },
  });
}

function toEntry(record: LoopRecord, opened: Opened | undefined): TranscriptEntry {
  const { seq: _seq, eventID, atMs, erased: _erased, kind, ...detail } = record;

  return {
    eventID,
    atMs,
    kind,
    turnID: 'turnID' in record ? record.turnID : null,
    detail: toJsonObject(detail),
    text: opened === undefined ? null : renderOpened(opened),
  };
}

function renderOpened(opened: Opened): string | null {
  if (opened.kind !== 'present') {
    return null;
  }

  return JSON.stringify(opened.payload);
}
