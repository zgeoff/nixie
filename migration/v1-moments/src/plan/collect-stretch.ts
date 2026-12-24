import { CONVERSATION_THREAD } from '../constants.ts';
import type { PlannedToolUse, V1ThreadRecord } from '../types.ts';

export interface PlannedStretch {
  readonly firstSeq: number;
  readonly lastSeq: number;
  readonly recordCount: number;
  readonly toolUses: readonly PlannedToolUse[];
  readonly unseenMessages: number;
}

export interface V1Span {
  readonly thread: string;
  readonly firstSequence: number;
  readonly lastSequence: number;
}

const SPOKEN_KINDS: ReadonlySet<string> = new Set(['owner_message', 'model.reply', 'task_message']);

// Where a v1 stretch lies in v2. Its messages moved to new places in the log, one after the other, so
// a tool use takes the place of the message before it, or of the first message, and an order there.
// A stretch with no message keeps its v1 places, which no message of a thread has.
export function collectStretch(records: readonly V1ThreadRecord[], span: V1Span): PlannedStretch {
  const inside = records.filter(
    (record) =>
      record.thread === span.thread &&
      record.sequence >= span.firstSequence &&
      record.sequence <= span.lastSequence,
  );

  const messageSeqs = inside.flatMap((record) => record.messageSeq ?? []);
  const firstSeq = messageSeqs.at(0);
  const uses = collectUses(records, inside);
  const leading = countLeading(inside, uses);
  let previousSeq: number | null = null;
  let position = -leading;
  const toolUses: PlannedToolUse[] = [];

  for (const record of inside) {
    if (record.messageSeq !== null) {
      previousSeq = record.messageSeq;
      position = 1;
      continue;
    }

    const use = uses.get(record.sequence);

    if (use === undefined) {
      continue;
    }

    toolUses.push({
      seq: previousSeq ?? firstSeq ?? record.sequence,
      position: firstSeq === undefined ? 0 : position,
      ...use,
    });

    position += 1;
  }

  return {
    firstSeq: firstSeq ?? span.firstSequence,
    lastSeq: messageSeqs.at(-1) ?? span.lastSequence,
    recordCount: messageSeqs.length + toolUses.length,
    toolUses,
    unseenMessages:
      span.thread === CONVERSATION_THREAD
        ? 0
        : inside.filter((record) => SPOKEN_KINDS.has(record.kind) && record.messageSeq === null)
            .length,
  };
}

type Use = Omit<PlannedToolUse, 'seq' | 'position'>;

// The tool uses of the stretch, each under its first record there. One that began before the
// stretch or ended after it comes whole.
function collectUses(
  records: readonly V1ThreadRecord[],
  inside: readonly V1ThreadRecord[],
): ReadonlyMap<number, Use> {
  const uses = new Map<number, Use>();
  const taken = new Set<string>();

  for (const record of inside) {
    const callID = pickCallID(record);

    if (callID === null || taken.has(callID)) {
      continue;
    }

    taken.add(callID);

    uses.set(
      record.sequence,
      buildUse(
        record,
        records.filter((one) => pickCallID(one) === callID),
      ),
    );
  }

  return uses;
}

const CALLED_KIND = 'tool_called';
const RESULT_KIND = 'tool_result';

function pickCallID(record: V1ThreadRecord): string | null {
  const callID = record.payload['callID'];

  return (record.kind === CALLED_KIND || record.kind === RESULT_KIND) && typeof callID === 'string'
    ? callID
    : null;
}

// v1's outcomes that v2 names another way.
const OUTCOMES: ReadonlyMap<string, string> = new Map([
  ['result', 'done'],
  ['error', 'failed'],
  ['queued', 'asked'],
]);

function buildUse(first: V1ThreadRecord, records: readonly V1ThreadRecord[]): Use {
  const called = records.find((record) => record.kind === CALLED_KIND);

  // A call that waited for approval has a result for the wait before its own.
  const result = records.findLast((record) => record.kind === RESULT_KIND);
  const name = called?.payload['tool'];
  const outcome = result?.payload['outcome'];

  return {
    atMs: (called ?? first).atMs,
    name: typeof name === 'string' ? name : 'unknown',
    outcome: typeof outcome === 'string' ? (OUTCOMES.get(outcome) ?? outcome) : null,
    input: formatField(called, 'input'),
    result: formatField(result, 'result') ?? formatField(result, 'message'),
  };
}

function formatField(record: V1ThreadRecord | undefined, name: string): string | null {
  const value = record?.content.kind === 'open' ? record.content.fields[name] : undefined;

  if (value === undefined) {
    return null;
  }

  return typeof value === 'string' ? value : JSON.stringify(value);
}

// How many tool uses stand before the first message.
function countLeading(inside: readonly V1ThreadRecord[], uses: ReadonlyMap<number, Use>): number {
  const first = inside.findIndex((record) => record.messageSeq !== null);

  return inside.slice(0, Math.max(first, 0)).filter((record) => uses.has(record.sequence)).length;
}
