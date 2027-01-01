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

  // A stop ends the turns of the whole thread, so its note shows once and under no agent.
  for (const [messageID, entries] of placeTurns({ ...input, turns: [], records: [] })) {
    lines.set(messageID, [...entries]);
  }

  for (const [inboxID, agentLabel] of labels) {
    const placed = placeTurns({
      ...input,
      stops: [],
      turns: input.turns.filter((turn) => inboxesByTurn.get(turn.turnID) === inboxID),
      records: input.records.filter((record) => inboxesByRecord.get(record.eventID) === inboxID),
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
      entries.toSorted((first, second) => first.atMs - second.atMs),
    ]),
  );
}
