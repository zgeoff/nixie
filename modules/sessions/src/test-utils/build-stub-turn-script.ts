import type { StubGuestScript } from '@heynixie/sandbox/test-utils';
import type { GuestFrame, HostFrame, SessionPoint } from '@heynixie/wire/guest';

type TurnFrame = Extract<HostFrame, { type: 'turn' }>;

export interface StubTurnEnd {
  readonly boundary?: SessionPoint;
  readonly reply?: string;
  readonly contextSize?: number;
  readonly terminalReason?: string;
}

const overflowReasons = new Set(['blocking_limit', 'prompt_too_long']);

export function buildStubTurnScript(pick: (turn: TurnFrame) => StubTurnEnd): StubGuestScript {
  return (turn) => {
    const end = pick(turn);
    const isOverflow = end.terminalReason !== undefined && overflowReasons.has(end.terminalReason);

    const frames: GuestFrame[] = [
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      ...(end.reply === undefined
        ? []
        : [
            {
              type: 'assistant' as const,
              messageID: crypto.randomUUID(),
              text: end.reply,
              toolUses: [],
            },
          ]),
      {
        type: 'ended',
        boundary: end.boundary ?? {
          harness: 'agent-sdk',
          sessionID: crypto.randomUUID(),
          messageID: crypto.randomUUID(),
        },
        outcome: isOverflow ? 'overflow' : 'finished',
        stopReason: isOverflow ? 'stop_sequence' : 'end_turn',
        ...(isOverflow ? { isError: true } : {}),
        ...(end.terminalReason === undefined ? {} : { terminalReason: end.terminalReason }),
        turns: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
        ...(end.contextSize === undefined
          ? {}
          : { context: { size: end.contextSize, window: 200_000 } }),
      },
    ];

    return frames;
  };
}
