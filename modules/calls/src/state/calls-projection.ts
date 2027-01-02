import { parseStored } from '@heynixie/kernel';
import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CALL_ENDS, CALL_KINDS } from '../constants.ts';
import type { CallsTables } from '../types.ts';

const opened = z.object({
  startedBy: z.enum(['you', 'nixie']),
  sessionID: z.string().nullable(),
  tabID: z.string().nullable(),
  rungBy: z.string().nullable(),
  threadID: z.string(),
  parentThreadID: z.string(),
  agentID: z.string().nullable(),
  agentInboxID: z.string(),
  model: z.string(),
  voice: z.string(),
  dollarsPerMinute: z.number().nullable(),
  ringEndsAtMs: z.int().nullable(),
});

const speech = z.object({
  connectionID: z.string(),
  grantID: z.string(),
  provider: z.string(),
  origin: z.string(),
});

const noSummary = z.object({ reason: z.string() });
const answered = z.object({ sessionID: z.string().nullable(), tabID: z.string() });
const connected = z.object({ isFirst: z.boolean() });
const minuteStarted = z.object({ minute: z.int() });
const ended = z.object({ endedBy: z.enum(CALL_ENDS) });

// One row for each call. It holds no words, so a forget leaves it.
export const CALLS_PROJECTION: Projection<CallsTables> = {
  name: 'calls',
  version: 4,
  kinds: Object.values(CALL_KINDS),
  reset: async (db) => {
    await db.deleteFrom('calls_calls').execute();
  },
  apply: writeEvent,
  forget: (db, event, isReplaying) =>
    isReplaying === true ? writeEvent(db, event) : Promise.resolve(),
};

async function writeEvent(
  db: Parameters<Projection<CallsTables>['apply']>[0],
  event: EventEnvelope,
): Promise<void> {
  const change = db.updateTable('calls_calls').where('call_id', '=', event.subject.id);

  await match(event.kind)
    .with(CALL_KINDS.opened, async (kind) => {
      const clear = parseStored(kind, opened, event.clear);

      await db
        .insertInto('calls_calls')
        .values({
          call_id: event.subject.id,
          thread_id: clear.threadID,
          state: clear.startedBy === 'you' ? 'connecting' : 'ringing',
          opened_event_id: event.eventID,
          opened_seq: event.seq,
          opened_at_ms: event.atMs,
          started_by: clear.startedBy,
          rung_by: clear.rungBy,
          parent_thread_id: clear.parentThreadID,
          agent_id: clear.agentID,
          agent_inbox_id: clear.agentInboxID,
          session_id: clear.sessionID,
          tab_id: clear.tabID,
          connection_id: null,
          grant_id: null,
          provider: null,
          origin: null,
          summary_reason: null,
          model: clear.model,
          voice: clear.voice,
          dollars_per_minute: clear.dollarsPerMinute,
          ring_ends_at_ms: clear.ringEndsAtMs,
          live_at_ms: null,
          minutes: 0,
          ended_at_ms: null,
          ended_by: null,
        })
        .execute();
    })
    .with(CALL_KINDS.bound, async (kind) => {
      const account = parseStored(kind, speech, event.clear);

      await change
        .set({
          connection_id: account.connectionID,
          grant_id: account.grantID,
          provider: account.provider,
          origin: account.origin,
        })
        .execute();
    })
    .with(CALL_KINDS.noSummary, async (kind) => {
      const skipped = parseStored(kind, noSummary, event.clear);

      await change.set({ summary_reason: skipped.reason }).execute();
    })
    .with(CALL_KINDS.answered, async (kind) => {
      const clear = parseStored(kind, answered, event.clear);

      await change
        .set({ state: 'connecting', session_id: clear.sessionID, tab_id: clear.tabID })
        .execute();
    })
    .with(CALL_KINDS.connected, async (kind) => {
      if (parseStored(kind, connected, event.clear).isFirst) {
        await change.set({ state: 'live', live_at_ms: event.atMs }).execute();
      }
    })
    .with(CALL_KINDS.minuteStarted, async (kind) => {
      await change.set({ minutes: parseStored(kind, minuteStarted, event.clear).minute }).execute();
    })
    .with(CALL_KINDS.ended, async (kind) => {
      await change
        .set({
          state: 'ended',
          ended_at_ms: event.atMs,
          ended_by: parseStored(kind, ended, event.clear).endedBy,
        })
        .execute();
    })
    .otherwise(() => Promise.resolve());
}
