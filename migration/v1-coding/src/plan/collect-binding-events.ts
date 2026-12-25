import { CODING_KINDS } from '@heynixie/coding';
import type { WatchedEvent, happenedPayload, startPayload, wordsPayload } from '@heynixie/coding';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation/import';
import { z } from 'zod';
import { NO_NAME, UNKNOWN_TARGET } from '../constants.ts';
import type { PlannedEvent, V1Binding, V1CodingRecord } from '../types.ts';
import { buildPlannedEvent } from './build-planned-event.ts';
import { collectInputEvents } from './collect-input-events.ts';
import type { BindingWords } from './pick-binding-words.ts';
import { V1_PAYLOADS } from './v1-payloads.ts';

export interface BindingFacts {
  readonly binding: V1Binding;

  // the record of the binding, and every record on the task's thread, oldest first
  readonly bound: V1CodingRecord;
  readonly records: readonly V1CodingRecord[];
  readonly words: BindingWords;

  // the place in the service's trail that nixie reads on from
  readonly cursor: string;

  // whether an older coding task worked with the same session
  readonly isRepeat: boolean;
}

export interface BindingEvents {
  readonly events: readonly PlannedEvent[];
  readonly isOpen: boolean;
}

const FINISHED_STATES = new Set(['stopped', 'failed', 'done', 'closed']);

// The events that the module would have written while v1 worked with a session: how it came to it,
// what the session did, and how it left it.
export function collectBindingEvents(facts: BindingFacts): BindingEvents {
  const binding = facts.binding;
  const bound = V1_PAYLOADS.bound.parse(facts.bound.payload);
  const lastReply = pickLastReply(facts.records);
  const events: PlannedEvent[] = [...collectBeginning(facts)];
  let watched: readonly WatchedEvent[] = bound.wake;
  let endedAtMs = bound.state === 'ended' ? facts.bound.atMs : null;
  const later = facts.records.filter((record) => record.sequence > facts.bound.sequence);

  for (const record of later) {
    if (record.kind === 'coding.wake_set') {
      watched = V1_PAYLOADS.wakeSet.parse(record.payload).wake;

      events.push(
        buildPlannedEvent({
          kind: CODING_KINDS.watchSet,
          atMs: record.atMs,
          by: 'assistant',
          clear: { watched: [...watched] },
        }),
      );
    }

    if (record.kind === 'coding.delivered') {
      events.push(...collectMessageEvents(binding.taskID, record));
    }

    if (record.kind === 'trigger.task_input') {
      const input = collectInputEvents(record, { binding, watched, lastReply });

      events.push(...input.events);

      endedAtMs ??= input.isEnd ? record.atMs : null;
    }
  }

  const isOpen =
    endedAtMs === null && binding.unboundAtMs === null && !FINISHED_STATES.has(binding.taskState);

  const lastAtMs = facts.records.at(-1)?.atMs ?? facts.bound.atMs;

  if (!isOpen) {
    events.push(
      ...(endedAtMs === null
        ? collectLeavingEvents(binding, binding.unboundAtMs ?? lastAtMs, watched)
        : [buildEnded('ended', endedAtMs)]),
    );
  }

  if (binding.taskState === 'closed') {
    const closed = facts.records.findLast((record) => record.kind === 'task.closed');

    events.push(
      buildPlannedEvent({
        kind: CODING_KINDS.closed,
        atMs: closed?.atMs ?? lastAtMs,
        by: 'system',
        clear: {},
      }),
    );
  }

  return { events, isOpen };
}

const replyFields = z.object({ summary: z.string() });

// v1 took the last reply from the service as it reported the end. A report of nixie's own words is
// no reply.
function pickLastReply(records: readonly V1CodingRecord[]): string | null {
  const report = records.findLast(
    (record) =>
      record.kind === 'task.run_report_requested' &&
      V1_PAYLOADS.reportRequested.parse(record.payload).outside === true,
  );

  return replyFields.safeParse(report?.fields).data?.summary ?? null;
}

function collectBeginning(facts: BindingFacts): readonly PlannedEvent[] {
  const binding = facts.binding;
  const words = facts.words;
  const bound = V1_PAYLOADS.bound.parse(facts.bound.payload);
  const start = binding.origin === 'started' ? words.start : null;
  const target = start?.target ?? UNKNOWN_TARGET;
  const name = words.name ?? start?.name ?? NO_NAME;

  const first = buildPlannedEvent({
    kind: CODING_KINDS.bound,
    atMs: facts.bound.atMs,
    by: 'system',
    clear: {
      externalID: binding.sessionID,
      how: binding.origin,
      state: bound.state,
      target,
      threadID: CONVERSATION_THREAD_ID,
      watched: bound.wake,
      cursor: facts.cursor,
    },
    payload: { name, brief: words.brief ?? start?.brief ?? '' } satisfies z.input<
      typeof wordsPayload
    >,
  });

  if (facts.isRepeat) {
    return [first];
  }

  // A session needs one event that begins its record. One whose start v1 no longer holds has no
  // repository to name, so it begins as a session that nixie found.
  const beginning =
    start === null || bound.actionID === null
      ? buildPlannedEvent({
          kind: CODING_KINDS.found,
          atMs: facts.bound.atMs,
          by: 'assistant',
          clear: { externalID: binding.sessionID, target, state: bound.state },
          payload: { name } satisfies z.input<typeof wordsPayload>,
        })
      : buildPlannedEvent({
          kind: CODING_KINDS.startBegan,
          atMs: start.atMs,
          by: 'assistant',
          clear: {
            actionID: bound.actionID,
            threadID: CONVERSATION_THREAD_ID,
            target,
            agent: start.agent,
            model: start.model,
            watched: bound.wake,
          },
          payload: {
            name: start.name,
            brief: start.brief,
            repo: { ...start.repo },
          } satisfies z.input<typeof startPayload>,
        });

  return [beginning, first];
}

// A message that v1 sent the session, so the answer to it still reaches whoever asked.
function collectMessageEvents(taskID: string, record: V1CodingRecord): readonly PlannedEvent[] {
  const delivered = V1_PAYLOADS.delivered.parse(record.payload);

  // v1's record names no action, and one message has one of its own.
  const clear = {
    actionID: `${taskID}/${delivered.messageRef}`,
    threadID: delivered.from === null ? null : CONVERSATION_THREAD_ID,
  };

  const common = { atMs: record.atMs, by: 'system' } as const;

  return [
    buildPlannedEvent({ ...common, kind: CODING_KINDS.answerDue, clear }),
    buildPlannedEvent({
      ...common,
      kind: CODING_KINDS.messageSent,
      clear: { ...clear, messageRef: delivered.messageRef },
    }),
  ];
}

// How v1 left a session that had not ended. It stopped a started one in the service, unless a rule
// or a failure kept the stop from it, and let every joined one run on.
function collectLeavingEvents(
  binding: V1Binding,
  atMs: number,
  watched: readonly WatchedEvent[],
): readonly PlannedEvent[] {
  const wasStopped =
    binding.origin === 'started' &&
    binding.unboundAtMs !== null &&
    (binding.wasStopped || binding.taskState !== 'stopped');

  if (!wasStopped) {
    return [
      buildPlannedEvent({
        kind: CODING_KINDS.letGo,
        atMs,
        by: 'system',
        clear: { reason: 'stopped' },
      }),
    ];
  }

  return [
    buildPlannedEvent({
      kind: CODING_KINDS.happened,
      atMs,
      by: 'system',
      clear: {
        what: 'ended',
        atMs,
        eventKey: null,
        messageRef: null,
        hasQuestion: false,
        isHeard: false,
        wakes: watched.includes('ended'),
      },
      payload: { text: null } satisfies z.input<typeof happenedPayload>,
    }),
    buildEnded('stopped', atMs),
  ];
}

function buildEnded(reason: 'ended' | 'stopped', atMs: number): PlannedEvent {
  return buildPlannedEvent({ kind: CODING_KINDS.ended, atMs, by: 'system', clear: { reason } });
}
