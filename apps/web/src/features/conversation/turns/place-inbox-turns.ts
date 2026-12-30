import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { sortValues } from '../../../system/utils/sort-values.ts';
import { placeTurns } from './place-turns.ts';
import type { PlaceTurnsInput } from './place-turns.ts';
import type { TurnEntry } from './types.ts';

export function placeInboxTurns(
  input: PlaceTurnsInput,
  labels: ReadonlyMap<string, string>,
  inboxesByTurn: ReadonlyMap<string, string>,
  inboxesByRecord: ReadonlyMap<string, string>,
): ReadonlyMap<string | null, readonly TurnEntry[]> {
  const lines = new Map<string | null, TurnEntry[]>();

  for (const [inboxID, agentLabel] of labels) {
    const placed = placeTurns({
      ...input,
      turns: input.turns.filter((turn) => inboxesByTurn.get(turn.turnID) === inboxID),
      records: input.records.filter((record) => inboxesByRecord.get(record.eventID) === inboxID),
      ...(inboxID === CONVERSATION_THREAD_ID ? {} : { stops: [] }),
    });

    for (const [messageID, entries] of placed) {
      const current = lines.get(messageID) ?? [];

      for (const entry of entries) {
        current.push({ ...entry, inboxID, agentLabel });
      }

      lines.set(messageID, current);
    }
  }

  return new Map(
    [...lines].map(([messageID, entries]) => [
      messageID,
      sortValues(entries, (first, second) => first.atMs - second.atMs),
    ]),
  );
}
