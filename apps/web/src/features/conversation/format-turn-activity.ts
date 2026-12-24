import type { TurnPreview } from './types.ts';

// The line under a running turn: the tool it waits on, or what the model does now.
export function formatTurnActivity(turn: TurnPreview | null): string | null {
  if (turn === null) {
    return null;
  }

  const running = turn.calls.findLast((call) => call.outcome === null);

  if (running !== undefined) {
    return `Using ${running.name}…`;
  }

  return turn.text === '' ? 'Thinking…' : 'Writing…';
}
