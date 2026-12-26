import type { SessionTurn } from '../types.ts';

interface CollectedTurns {
  readonly turns: readonly SessionTurn[];
  readonly isCut: boolean;
}

// The newest whole turns that fit together within the limit, oldest first. When not even the newest
// one fits, it keeps the end of that turn's reply, then its newest tools, then the end of its input.
export function collectTurns(
  turns: readonly SessionTurn[],
  count: number,
  limit: number,
): CollectedTurns {
  const newest = turns.slice(-count).toReversed();
  const kept: SessionTurn[] = [];
  let used = 0;

  for (const turn of newest) {
    const size = turn.user.length + turn.assistant.length + turn.tools.join('').length;

    if (used + size > limit) {
      break;
    }

    kept.push(turn);

    used += size;
  }

  const [latest] = newest;

  if (kept.length > 0 || latest === undefined) {
    return { turns: kept.toReversed(), isCut: kept.length < newest.length };
  }

  const assistant = latest.assistant.slice(-limit);
  const tools = collectNewestTools(latest.tools, limit - assistant.length);
  const room = limit - assistant.length - tools.join('').length;
  const user = latest.user.slice(Math.max(0, latest.user.length - room));

  return { turns: [{ user, assistant, tools }], isCut: true };
}

// The newest whole tool names that fit in the room, oldest first.
function collectNewestTools(tools: readonly string[], room: number): readonly string[] {
  const kept: string[] = [];
  let used = 0;

  for (const tool of tools.toReversed()) {
    if (used + tool.length > room) {
      break;
    }

    kept.push(tool);

    used += tool.length;
  }

  return kept.toReversed();
}
