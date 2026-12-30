import type { InboxID } from '../../../system/types.ts';
import { pickWaitIdentity } from '../pick-wait-identity.ts';
import type { TurnsView } from '../turns/use-turns.ts';
import type { TurnRecords } from '../use-turn-records.ts';
import type { Participant } from './types.ts';
import type { InboxPreview } from './use-thread-previews.ts';

interface ParticipantActivityInput {
  readonly members: readonly Participant[];
  readonly labels: ReadonlyMap<string, string>;
  readonly previews: ReadonlyMap<InboxID, InboxPreview>;
  readonly turns: TurnsView;
  readonly records: TurnRecords;
}

export function pickParticipantActivity(input: ParticipantActivityInput) {
  const ended = new Set(input.records.endedTurnIDs);
  const running = new Map<string, string>();

  for (const turn of input.turns.turns) {
    if (turn.endedAtMs !== null) {
      ended.add(turn.turnID);
    }
  }

  for (const preview of input.previews.values()) {
    for (const turnID of preview.live.endedTurnIDs) {
      ended.add(turnID);
    }
  }

  for (const turn of input.turns.turns) {
    const id = input.turns.inboxes.get(turn.turnID);

    if (id !== undefined && !ended.has(turn.turnID)) {
      running.set(id, turn.turnID);
    }
  }

  return input.members.map((member) => {
    const preview = input.previews.get(member.inboxID);
    const active = preview?.live.turn ?? null;
    const turn = active !== null && !ended.has(active.turnID) ? active : null;
    const wait = active !== null && turn === null ? null : (preview?.retryWait ?? null);
    const shown = turn?.turnID ?? running.get(member.inboxID) ?? pickWaitIdentity(wait);
    const cutReplies = preview?.live.cutReplies ?? [];

    return {
      member,
      label: input.labels.get(member.inboxID) ?? 'Agent',
      turn,
      shown,
      replies: [
        ...(preview?.live.replies ?? []),
        ...cutReplies.filter((reply) => reply.turnID === shown),
      ],
      wait,
      line: preview?.line ?? null,
    };
  });
}
