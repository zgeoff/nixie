import type { ActionRecord } from '../../../system/activity/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { sortValues } from '../../../system/utils/sort-values.ts';
import type { Message, TranscriptRecord } from '../types.ts';
import { formatTurnEnd } from './format-turn-end.ts';
import { pickSummaryText } from './pick-summary-text.ts';
import type { PlacedTool, Turn, TurnEntry } from './types.ts';

export interface PlaceTurnsInput {
  // oldest first
  readonly messages: readonly Pick<
    Message,
    'messageID' | 'sourceMessageID' | 'atMs' | 'author' | 'agentName'
  >[];
  readonly turns: readonly Turn[];
  readonly stops?: readonly {
    readonly id: string;
    readonly atMs: number;
    readonly text: string;
  }[];

  // what nixie recorded of each action the turns' tools began, by its ID
  readonly actions: ReadonlyMap<string, ActionRecord>;

  // The transcript's records. One that renewed the context always shows, a summary gives its line its
  // words, and all of them show with the switch on.
  readonly records: readonly TranscriptRecord[];
  readonly showsRecords: boolean;
  readonly isOrdinary?: boolean | undefined;

  // the words of each answer that was cut off while this page watched, by its turn
  readonly cutTexts: ReadonlyMap<string, string>;
  readonly youID: string;
}

// spot: the index of the message it stands after, or -1 for before them all
interface Placed {
  readonly spot: number;
  readonly entry: TurnEntry;
}

// The lines of each turn, by the message they stand after, or null for those before every message
// shown. A tool stands after the last message before it began, and always before its turn's reply.
export function placeTurns(
  input: PlaceTurnsInput,
): ReadonlyMap<string | null, readonly TurnEntry[]> {
  const placed = sortValues(
    [
      ...input.turns.flatMap((turn) => placeTurn(turn, input)),
      ...placeRecords(input),
      ...(input.stops ?? []).map((stop): Placed => ({
        spot: pickSpot(input, stop.atMs),
        entry: { key: stop.id, atMs: stop.atMs, kind: 'end', text: stop.text },
      })),
    ],
    (first, second) => first.entry.atMs - second.entry.atMs,
  );

  const byMessage = new Map<string | null, TurnEntry[]>();

  for (const line of placed) {
    const messageID = input.messages[line.spot]?.messageID ?? null;

    byMessage.set(messageID, [...(byMessage.get(messageID) ?? []), line.entry]);
  }

  return byMessage;
}

function placeTurn(turn: Turn, input: PlaceTurnsInput): readonly Placed[] {
  const start = pickSpot(input, turn.startedAtMs);

  const reply = input.messages.findIndex(
    (message) => message.messageID === turn.replyID || message.sourceMessageID === turn.replyID,
  );

  const cutIn = pickCutIn(turn, input);
  const endedAtMs = turn.endedAtMs ?? Number.POSITIVE_INFINITY;
  const isRunning = turn.endedAtMs === null;
  const next = reply === -1 ? cutIn : reply;
  const end = next === -1 ? pickSpot(input, endedAtMs) : next - 1;
  const groups = collectGroups(turn, input, end);

  const isSilent =
    input.isOrdinary === true && turn.outcome === 'finished' && turn.replyID === null;

  const cutMessage = input.messages[cutIn];

  const outcomeText =
    input.isOrdinary === true && cutMessage?.agentName !== undefined
      ? `${cutMessage.agentName}’s message interrupted this turn.`
      : formatTurnEnd(turn, cutIn !== -1, input.isOrdinary);

  const endText = isSilent ? null : outcomeText;
  const cutText = input.isOrdinary === true ? undefined : input.cutTexts.get(turn.turnID);

  // the totals follow the last tool, or stand alone for a turn that used none
  const lines =
    groups.length === 0 && !isRunning && !isSilent
      ? [{ spot: end, atMs: endedAtMs, tools: [] }]
      : groups;

  return [
    ...(turn.compaction === null
      ? []
      : [
          {
            spot: start,
            entry: {
              key: `${turn.turnID}/summary`,
              atMs: turn.startedAtMs,
              kind: 'summary' as const,
              compaction: turn.compaction,
              text: pickSummaryText(input.records, turn.turnID),
            },
          },
        ]),
    ...lines.map((line, index) => ({
      spot: line.spot,
      entry: {
        key: `${turn.turnID}/tools/${index}`,
        atMs: line.atMs,
        kind: 'tools' as const,
        tools: line.tools,
        totals: index === lines.length - 1 && !isRunning ? turn : null,
      },
    })),
    ...(cutText === undefined
      ? []
      : [
          {
            spot: end,
            entry: {
              key: `${turn.turnID}/cut`,
              atMs: endedAtMs,
              kind: 'cut' as const,
              text: cutText,
            },
          },
        ]),
    ...(endText === null
      ? []
      : [
          {
            spot: end,
            entry: {
              key: `${turn.turnID}/end`,
              atMs: endedAtMs,
              kind: 'end' as const,
              text: endText,
            },
          },
        ]),
    ...collectForgets(turn, input.actions).map((record) => ({
      spot: reply === -1 ? end : reply,
      entry: {
        key: `${record.id}/forget`,
        atMs: endedAtMs,
        kind: 'forget' as const,
        record,
      },
    })),
  ];
}

function pickSpot(input: PlaceTurnsInput, atMs: number): number {
  return input.messages.findLastIndex((message) => message.atMs <= atMs);
}

// A message that cuts in ends the turn at once, so one that waited for a tool, and that you then
// stopped, isn't it.
const cutInMs = 5000;

// The place of your message that ended the turn, or -1 for a turn that ended some other way.
function pickCutIn(turn: Turn, input: PlaceTurnsInput): number {
  const endedAtMs = turn.endedAtMs;

  if (turn.outcome !== 'interrupted' || endedAtMs === null) {
    return -1;
  }

  if (input.isOrdinary === true) {
    const interrupted = input.records.findLast(
      (record) => record.kind === 'interrupt' && record.turnID === turn.turnID,
    );

    const post = interrupted?.detail['post'];
    const id = pickField(post, 'id');

    return pickField(post, 'type') === 'conversation.message' && typeof id === 'string'
      ? input.messages.findIndex((message) => message.messageID === id)
      : -1;
  }

  return input.messages.findLastIndex(
    (message) =>
      message.author.kind === 'actor' &&
      message.author.actorID === input.youID &&
      message.atMs > turn.startedAtMs &&
      message.atMs <= endedAtMs &&
      message.atMs >= endedAtMs - cutInMs,
  );
}

interface ToolGroup {
  readonly spot: number;
  readonly atMs: number;
  readonly tools: PlacedTool[];
}

// The turn's tools, folded where no message stands between them. A tool that began no action stands
// beside the one before it.
function collectGroups(turn: Turn, input: PlaceTurnsInput, end: number): readonly ToolGroup[] {
  const records = turn.tools.map((tool) =>
    tool.actionID === null ? null : (input.actions.get(tool.actionID) ?? null),
  );

  const groups: ToolGroup[] = [];
  let atMs = records.find((record) => record !== null)?.atMs ?? turn.startedAtMs;

  for (const [index, tool] of turn.tools.entries()) {
    const record = records[index] ?? null;

    atMs = record?.atMs ?? atMs;

    const spot = Math.min(pickSpot(input, atMs), end);
    const last = groups.at(-1);
    const placed = { name: tool.name, outcome: tool.outcome, actionID: tool.actionID, record };

    if (last?.spot === spot) {
      last.tools.push(placed);
    } else {
      groups.push({ spot, atMs, tools: [placed] });
    }
  }

  return groups;
}

function collectForgets(
  turn: Turn,
  actions: ReadonlyMap<string, ActionRecord>,
): readonly ActionRecord[] {
  return turn.tools.flatMap((tool) => {
    const record = actions.get(tool.actionID ?? '');

    return record?.operation === 'conversation.forget' && record.result === 'done' ? [record] : [];
  });
}

function placeRecords(input: PlaceTurnsInput): readonly Placed[] {
  return input.records.flatMap((record) => {
    const spot = pickSpot(input, record.atMs);
    const reason = record.detail['reason'];

    const renewal: readonly Placed[] =
      record.kind === 'renewed'
        ? [
            {
              spot,
              entry: {
                key: `${record.eventID}/renewal`,
                atMs: record.atMs,
                kind: 'renewal',
                reason: typeof reason === 'string' ? reason : '',
              },
            },
          ]
        : [];

    const shown: readonly Placed[] = input.showsRecords
      ? [{ spot, entry: { key: record.eventID, atMs: record.atMs, kind: 'record', record } }]
      : [];

    return [...renewal, ...shown];
  });
}
