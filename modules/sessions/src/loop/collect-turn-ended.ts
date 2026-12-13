import type { LogRecord } from '@heynixie/log/records';
import type { ModelPrices, modelTurnEndedCodec } from '@heynixie/models';
import {
  messageFieldsSchema,
  modelInputAddedCodec,
  modelMessageCodec,
  modelRequestStartedCodec,
} from '@heynixie/models';
import { collectCompactionRequests } from './collect-compaction-requests';
import { collectTurnSpend } from './collect-turn-spend';
import { isImageUpdate } from './is-image-update';
import type { TurnEnd } from './pick-turn-end';
import { toContextTokens } from './to-context-tokens';

export interface TurnEndedFacts {
  readonly prices: ModelPrices | null;

  readonly contextWindow: number;
}

type TurnEndedPayload = Omit<ReturnType<typeof modelTurnEndedCodec.decode>, 'model' | 'profile'>;

// The turn_ended payload, less its model fields, from the records after the last turn end. The
// marks take the first inbox input's pinned memory, the highest of each mark, and every memory
// retrieved and every wait notice told.
export function collectTurnEnded(
  records: readonly LogRecord[],
  end: TurnEnd,
  facts: TurnEndedFacts,
): TurnEndedPayload {
  const compactions = collectCompactionRequests(records);

  // a compaction's message holds a summary, which no reply and no context of the turn comes from
  const messages = records.flatMap((record) => {
    if (record.kind !== modelMessageCodec.kind) {
      return [];
    }

    const message = modelMessageCodec.decode(record.payload);

    return compactions.has(message.request) ? [] : [message];
  });

  const answered = messages.at(-1) ?? null;
  const turns = records.filter((record) => record.kind === modelRequestStartedCodec.kind).length;

  // the newest answer whose guest reported usage, when the newest reported none
  const reported = messages.findLast((message) => message.usage !== undefined)?.usage;
  const contextSize = reported === undefined ? null : toContextTokens(reported);

  const emptyClockFrom =
    end.outcome === 'finished' && end.isSilent ? findEmptyClock(records, compactions) : null;

  return {
    ...end,
    ...(emptyClockFrom === null ? {} : { emptyClockFrom }),
    stopReason: answered?.stop ?? null,
    turns,
    ...collectTurnSpend(records, facts.prices),
    ...(contextSize === null ? {} : { contextSize, contextWindow: facts.contextWindow }),
    ...collectTurnMarks(records),
    sessionImageBytes: 0,
    sessionImageCount: 0,
  };
}

function findEmptyClock(
  records: readonly LogRecord[],
  compactions: ReadonlySet<number>,
): number | null {
  const inputs = records.filter(
    (record) => record.kind === modelInputAddedCodec.kind && !isImageUpdate(record),
  );

  const clock = inputs.at(-2);
  const result = inputs.at(-1);

  if (
    clock === undefined ||
    result === undefined ||
    !inputs.slice(0, -1).every((input) => modelInputAddedCodec.decode(input.payload).isClock) ||
    !modelInputAddedCodec.decode(result.payload).endsTurn
  ) {
    return null;
  }

  const answers = records.filter(
    (record) =>
      record.kind === modelMessageCodec.kind &&
      !compactions.has(modelMessageCodec.decode(record.payload).request),
  );

  const [answer] = answers;

  if (answers.length !== 1 || answer?.erasable.status !== 'readable') {
    return null;
  }

  const message = messageFieldsSchema.parse(answer.erasable.fields).message;
  const calls = message.content.filter((block) => block.type === 'call');
  const hasReply = message.content.some((block) => block.type === 'text' && block.text !== '');

  return calls.length === 1 && !hasReply ? clock.sequence : null;
}

type TurnMarks = Pick<
  TurnEndedPayload,
  | 'pinnedCore'
  | 'retrieved'
  | 'retrievedMessages'
  | 'invalidatedThrough'
  | 'recalledThrough'
  | 'memoryNotedThrough'
  | 'waitNoticesTold'
>;

type InputMarks = NonNullable<ReturnType<typeof modelInputAddedCodec.decode>['marks']>;

function collectTurnMarks(records: readonly LogRecord[]): TurnMarks {
  const marks = records.flatMap((record): InputMarks[] => {
    if (record.kind !== modelInputAddedCodec.kind) {
      return [];
    }

    const payload = modelInputAddedCodec.decode(record.payload);

    return payload.marks === undefined ? [] : [payload.marks];
  });

  const highest = (pick: (mark: InputMarks) => number | undefined) => {
    const values = marks.flatMap((mark) => {
      const value = pick(mark);

      return value === undefined ? [] : [value];
    });

    return values.length === 0 ? undefined : Math.max(...values);
  };

  const recalledThrough = highest((mark) => mark.recalledThrough);
  const memoryNotedThrough = highest((mark) => mark.memoryNotedThrough);
  const retrievedMessages = marks.flatMap((mark) => mark.retrievedMessages ?? []);
  const waitNoticesTold = marks.flatMap((mark) => mark.waitNoticesTold ?? []);

  return {
    pinnedCore: marks[0]?.pinnedCore ?? [],
    retrieved: collectUniqueRefs(marks.flatMap((mark) => mark.retrieved)),
    ...(retrievedMessages.length === 0 ? {} : { retrievedMessages }),
    invalidatedThrough: highest((mark) => mark.invalidatedThrough) ?? 0,
    ...(recalledThrough === undefined ? {} : { recalledThrough }),
    ...(memoryNotedThrough === undefined ? {} : { memoryNotedThrough }),
    ...(waitNoticesTold.length === 0 ? {} : { waitNoticesTold }),
  };
}

interface MemoryRef {
  readonly itemID: string;
  readonly version: number;
}

function collectUniqueRefs(refs: readonly MemoryRef[]): MemoryRef[] {
  const seen = new Set<string>();

  return refs.filter((ref) => {
    const key = `${ref.itemID}@${ref.version}`;
    const isNew = !seen.has(key);

    seen.add(key);

    return isNew;
  });
}
