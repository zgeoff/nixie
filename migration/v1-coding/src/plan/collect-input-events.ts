import { CODING_KINDS } from '@heynixie/coding';
import type { CODING_CLEARS, WatchedEvent, happenedPayload } from '@heynixie/coding';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation/import';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { V1_SOURCE_PREFIX } from '../constants.ts';
import type { PlannedEvent, V1Binding, V1CodingRecord } from '../types.ts';
import { buildPlannedEvent } from './build-planned-event.ts';
import { V1_PAYLOADS } from './v1-payloads.ts';

type HappenedClear = z.input<(typeof CODING_CLEARS)['coding.happened']>;

type Said = Pick<HappenedClear, 'what' | 'messageRef' | 'wakes'>;

const sourceOnly = z.object({ source: z.string() });

export interface InputEvents {
  readonly events: readonly PlannedEvent[];
  readonly isEnd: boolean;
}

export interface InputFacts {
  readonly binding: Pick<V1Binding, 'readCursor'>;
  readonly watched: readonly WatchedEvent[];

  // the session's last reply, or null when v1 has none
  readonly lastReply: string | null;
}

// What the module writes for one event that v1 took from the service's trail. One that v1 woke the
// task for comes in as told, so nothing old is heard again.
export function collectInputEvents(record: V1CodingRecord, facts: InputFacts): InputEvents {
  if (!sourceOnly.parse(record.payload).source.startsWith(V1_SOURCE_PREFIX)) {
    return { events: [], isEnd: false };
  }

  const input = V1_PAYLOADS.input.parse(record.payload);

  const said = match(input.facts)
    .returnType<Said>()
    .with({ kind: 'state' }, (one) => ({
      what: one.state,
      messageRef: null,
      wakes:
        one.state === 'ended' ? (one.wakeOnEnd ?? facts.watched.includes('ended')) : input.wake,
    }))
    .with({ kind: 'note' }, (note) => ({ what: note.label, messageRef: null, wakes: input.wake }))
    .with({ kind: 'answered' }, { kind: 'unanswered' }, (answer) => ({
      what: answer.kind,
      messageRef: answer.messageRef,
      wakes: input.wake,
    }))
    .exhaustive();

  const isEnd = said.what === 'ended';
  const text = isEnd ? facts.lastReply : pickText(record);

  const happened = buildPlannedEvent({
    kind: CODING_KINDS.happened,
    atMs: record.atMs,
    by: 'system',
    clear: {
      ...said,
      atMs: input.occurredAt,
      eventKey: input.dedupeKey,
      hasQuestion: said.what === 'waiting' && text !== null,
      isHeard: input.wake,
    },
    payload: { text } satisfies z.input<typeof happenedPayload>,
  });

  if (!input.wake) {
    return { events: [happened], isEnd };
  }

  // A task that stopped before it read the event told nobody.
  const threadID = record.sequence <= facts.binding.readCursor ? CONVERSATION_THREAD_ID : null;

  return {
    events: [happened, { type: 'told', atMs: record.atMs, messageRef: said.messageRef, threadID }],
    isEnd,
  };
}

// Each kind of event keeps its words under a name of its own.
const eventFields = z.object({
  event: z.object({
    question: z.string().nullable().optional(),
    text: z.string().optional(),
    answer: z.string().optional(),
    reason: z.string().optional(),
  }),
});

function pickText(record: V1CodingRecord): string | null {
  const event = eventFields.safeParse(record.fields).data?.event;

  return event?.question ?? event?.text ?? event?.answer ?? event?.reason ?? null;
}
