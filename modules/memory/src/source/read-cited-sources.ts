import type { Log, LogRecord } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import { conversationTaskID } from '@heynixie/tasks/task';
import { toolCalledCodec } from '@heynixie/tools/records';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { readLogEntryRecord } from '../log/read-log-page';
import { readRemovedSequences } from '../record/read-removed-sequences';
import type { MemorySource, MemorySourceKind } from '../types';

// Both outcomes name where the content of each event that opened came from, sorted and with no
// repeat, as a rule names a source.
export type CitedSources =
  | {
      readonly status: 'ok';
      readonly sources: readonly MemorySource[];
      readonly ruleSources: readonly RuleSource[];
    }
  | {
      readonly status: 'unknown';
      readonly eventIDs: readonly number[];
      readonly ruleSources: readonly RuleSource[];
    };

interface ReadEvent {
  readonly eventID: number;
  readonly source: MemorySource | null;
  readonly ruleSource: RuleSource | null;
}

// Reads each cited event as log.read opens it by ID, from any thread, with its text. An event that
// log.read cannot open that way, because it never existed, was forgotten or expired, is unknown.
// The kind, the tool, the task and the rule source come from the event's record, never the caller.
export async function readCitedSources(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  eventIDs: readonly number[],
): Promise<CitedSources> {
  const unique = [...new Set(eventIDs)];

  const removed = await readRemovedSequences(log.writer.db, unique);

  const read = await Promise.all(
    unique.map(async (eventID): Promise<ReadEvent> => {
      if (removed.has(eventID)) {
        return { eventID, source: null, ruleSource: null };
      }

      const opened = await readLogEntryRecord(log, { sequence: eventID });

      if (opened === null || opened.entry.text === null) {
        return { eventID, source: null, ruleSource: null };
      }

      return {
        eventID,
        source: await readSource(log, opened.record),
        ruleSource: pickRuleSource(opened.record),
      };
    }),
  );

  const ruleSources = [
    ...new Set(read.flatMap((entry) => (entry.ruleSource === null ? [] : [entry.ruleSource]))),
  ].toSorted();

  const unknown = read.filter((entry) => entry.source === null).map((entry) => entry.eventID);

  if (unknown.length > 0) {
    return { status: 'unknown', eventIDs: unknown, ruleSources };
  }

  return {
    status: 'ok',
    sources: read.flatMap((entry) => (entry.source === null ? [] : [entry.source])),
    ruleSources,
  };
}

async function readSource(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  record: LogRecord,
): Promise<MemorySource | null> {
  const kind = pickSourceKind(record.kind);

  if (kind === null) {
    return null;
  }

  return {
    eventID: record.sequence,
    kind,
    tool: kind === 'tool_result' ? await readSourceTool(log, record) : null,
    task: record.thread === conversationTaskID ? null : record.thread,
  };
}

function pickSourceKind(recordKind: string): MemorySourceKind | null {
  if (recordKind === 'owner_message') {
    return 'owner_message';
  }

  if (recordKind === 'model.reply') {
    return 'assistant_message';
  }

  if (recordKind === 'task_message') {
    return 'task_message';
  }

  return recordKind === 'tool_result' || recordKind === 'action.outcome' ? 'tool_result' : null;
}

const outcomeHeader = z.object({ tool: z.string() });

async function readSourceTool(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  record: LogRecord,
): Promise<string | null> {
  if (record.kind === 'action.outcome') {
    const header = outcomeHeader.safeParse(record.payload);

    return header.success ? header.data.tool : null;
  }

  if (record.parent === null) {
    return null;
  }

  const [call] = await readRecords(log, {
    afterSequence: record.parent - 1,
    beforeSequence: record.parent + 1,
    kinds: ['tool_called'],
    limit: 1,
  });

  return call === undefined
    ? null
    : (toolCalledCodec.tryDecodePartial(call.record.payload)?.tool ?? null);
}

function pickRuleSource(record: LogRecord): RuleSource | null {
  if (record.kind === 'task_message') {
    return 'task';
  }

  return match(record.contentSource)
    .with('owner', () => 'owner' as const)
    .with('owner_data', () => 'own_data' as const)
    .with('untrusted', () => 'outside' as const)
    .otherwise(() => null);
}
