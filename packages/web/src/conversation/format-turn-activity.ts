import { match } from 'ts-pattern';
import type { EndedTurn, TurnCall, TurnPreview } from './apply-live-event.ts';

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

export function formatCall(call: TurnCall): string {
  const outcome = match(call.outcome)
    .with(null, () => 'running')
    .with('done', () => 'done')
    .with('held', () => 'waits for your approval')
    .with('denied', () => 'refused by a rule')
    .with('invalid', () => 'refused its input')
    .with('failed', () => 'failed')
    .with('stopped', () => 'nixie was stopping')
    .with('unknown', () => 'outcome unknown')
    .with('interrupted', () => 'stopped')
    .with('gated', () => 'did not run')
    .exhaustive();

  return `${call.name}: ${outcome}`;
}

// How a turn ended, when the owner needs to know; a finished turn says nothing.
// A failed turn shows no line, since the loop posts its own message that says why it failed.
export function formatTurnEnd(turn: EndedTurn): string | null {
  return match(turn.outcome)
    .with('finished', () => null)
    .with('interrupted', () => 'You stopped this turn.')
    .with('failed', () => null)
    .with(
      'limit',
      () => 'nixie stopped this turn at its limit of model requests. Send a message to go on.',
    )
    .exhaustive();
}
