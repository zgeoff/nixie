import { match } from 'ts-pattern';
import type { EndedCall, EndedTurn, TurnPreview } from './types.ts';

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

// A preview names only how a tool use ended, so a send never reads as gone out: Activity shows
// whether it went through.
export function formatCall(call: EndedCall): string {
  const outcome = match(call.outcome)
    .with('done', () => 'done')
    .with('asked', () => 'waits for your approval')
    .with('denied', () => 'refused by a rule')
    .with('refused', () => 'refused')
    .with('rejected', () => 'you rejected it')
    .with('withdrawn', () => 'withdrawn')
    .with('expired', () => 'nobody answered in time')
    .with('invalid', () => 'refused its input')
    .with('unreachable', () => 'not available here')
    .with('revoked', () => 'cancelled')
    .with('failed', () => 'failed')
    .with('stopped', () => 'nixie was stopping')
    .with('sending', 'sent', () => 'send started, see Activity')
    .with('diverged', () => 'did not match its earlier run')
    .with('interrupted', () => 'stopped')
    .with('gated', () => 'did not run')
    .with('over-limit', () => 'over its limit, so it did not run')
    .with('unknown', () => 'may or may not have run')
    .with('unseen', () => 'ended while this page was away, see Activity')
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
