import type { Log, LogRecord, LogTables } from '@heynixie/log/records';
import { parseJSONObject, readRecords } from '@heynixie/log/records';
import type { EventKind } from '@heynixie/sessions/events';
import { formatHold } from '@heynixie/sessions/events';
import type { TurnNoteRange } from '@heynixie/sessions/turn';
import { isWakingRecord, waitNoticeCodec } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import { z } from 'zod';
import type { StartOutage } from '../types';

export function buildOutageKind(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
): EventKind<StartOutage> {
  return {
    name: 'outage',
    isUncapped: true,
    isLiveOnly: true,
    read: async (range) => {
      const records = await readRecords(log, {
        afterSequence: range.after,
        beforeSequence: range.through + 1,
        kinds: [
          'server.started',
          'nixie.paused',
          'nixie.resumed',
          'nixie.task_exempted',
          'task.paused',
          'task.resumed',
        ],
        limit: 1000,
      });

      const holds = collectHolds(records.map((entry) => entry.record));

      if (holds.length === 0) {
        return [];
      }

      const work = await readPendingWork(log, range);

      return holds
        .flatMap((hold) => collectUntoldIntervals(hold, work.told))
        .filter((hold) => work.dueAtMs < hold.upAtMs)
        .map((detail) => ({ sequence: detail.downSequence, at: detail.upAtMs, detail }));
    },
    render: (detail, settings) => formatHold(detail.downAtMs, detail.upAtMs, settings.timeZone),
  };
}

const startPayload = z.object({
  outage: z
    .object({ downAtMs: z.number(), upAtMs: z.number(), downSequence: z.number() })
    .optional(),
});

// A pause can outlast a restart or a pause of the conversation. Join overlapping intervals.
function collectHolds(records: readonly LogRecord[]): StartOutage[] {
  const spans: StartOutage[] = [];

  const open = new Map<string, LogRecord>();

  for (const record of records) {
    if (record.kind === 'server.started') {
      const parsed = startPayload.safeParse(record.payload);

      if (parsed.success && parsed.data.outage !== undefined) {
        spans.push(parsed.data.outage);
      }

      continue;
    }

    const task = record.kind === 'task.paused' || record.kind === 'task.resumed';

    if (
      (task || record.kind === 'nixie.task_exempted') &&
      record.payload['taskID'] !== conversationTaskID
    ) {
      continue;
    }

    const scope = task ? 'task' : 'nixie';
    const start = open.get(scope);

    if (record.kind === 'nixie.paused' || record.kind === 'task.paused') {
      open.set(scope, start ?? record);
    } else if (start !== undefined) {
      open.delete(scope);

      spans.push({
        downAtMs: start.recordedAt.getTime(),
        downSequence: start.sequence,
        upAtMs: record.recordedAt.getTime(),
      });
    }
  }

  const holds: StartOutage[] = [];

  for (const span of spans.toSorted((left, right) => left.downAtMs - right.downAtMs)) {
    const last = holds.at(-1);

    if (last !== undefined && last.upAtMs >= span.downAtMs) {
      holds[holds.length - 1] = { ...last, upAtMs: Math.max(last.upAtMs, span.upAtMs) };
    } else if (span.upAtMs > span.downAtMs) {
      holds.push(span);
    }
  }

  return holds;
}

// A paused reminder first enters the inbox after resume. Its due time, not its arrival, tells
// whether the conversation had work waiting. Read only the envelope, never the message text.
async function readPendingWork(log: Pick<Log, 'writer'>, range: TurnNoteRange) {
  const records = await log.writer.db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['thread', 'kind', 'payload', 'recorded_at'])
    .where('thread', '=', conversationTaskID)
    .where('sequence', '>', range.after)
    .where('sequence', '<=', range.through)
    .execute();

  const told = [];
  let dueAtMs = Number.POSITIVE_INFINITY;

  for (const record of records) {
    const payload = parseJSONObject(record.payload);

    if (record.kind === 'spend.wait_notice') {
      told.push(waitNoticeCodec.decode(payload));
      continue;
    }

    if (record.kind === 'conversation.clock' || !isWakingRecord({ ...record, payload })) {
      continue;
    }

    let due = record.recorded_at;

    if (record.kind === 'trigger.fired' && typeof payload['scheduledFor'] === 'string') {
      due = Date.parse(payload['scheduledFor']);
    }

    if (record.kind === 'timer.fired' && typeof payload['dueAt'] === 'number') {
      due = payload['dueAt'];
    }

    if (Number.isFinite(due)) {
      dueAtMs = Math.min(dueAtMs, due);
    }
  }

  return { dueAtMs, told: told.toSorted((left, right) => left.sinceMs - right.sinceMs) };
}

// An inbox notice can cover just the middle of a longer hold. Keep both uncovered ends.
function collectUntoldIntervals(
  hold: StartOutage,
  told: readonly { sinceMs: number; untilMs: number }[],
): StartOutage[] {
  const intervals: StartOutage[] = [];
  let start = hold.downAtMs;

  for (const notice of told) {
    if (notice.sinceMs >= hold.upAtMs) {
      break;
    }

    if (notice.sinceMs > start) {
      intervals.push({ ...hold, downAtMs: start, upAtMs: notice.sinceMs });
    }

    start = Math.max(start, notice.untilMs);
  }

  if (start < hold.upAtMs) {
    intervals.push({ ...hold, downAtMs: start });
  }

  return intervals;
}
