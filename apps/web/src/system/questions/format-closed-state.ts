import { match } from 'ts-pattern';
import type { ClosedState } from './types.ts';

// How a question that no longer waits was closed.
export function formatClosedState(closed: ClosedState): string {
  return match(closed)
    .with({ kind: 'answered' }, (state) =>
      match(state.choice)
        .with('approve', () => 'It was already answered: approved.')
        .with('reject', () => 'It was already answered: rejected.')
        .otherwise((choice) => `It was already answered: ${choice}.`),
    )
    .with(
      { kind: 'withdrawn', by: { kind: 'changed' } },
      () => 'It was withdrawn because what it would use changed.',
    )
    .with({ kind: 'withdrawn' }, () => 'It was withdrawn before anyone answered.')
    .with({ kind: 'expired' }, () => 'Nobody answered it in time, so nothing ran.')
    .exhaustive();
}
