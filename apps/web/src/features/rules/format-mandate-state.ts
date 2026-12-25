import { match } from 'ts-pattern';
import type { ListedMandate } from './types.ts';

export function formatMandateState(state: ListedMandate['state']): string {
  return match(state)
    .with('pending', () => 'Waits for your approval')
    .with('active', () => 'In force')
    .with('rejected', () => 'You rejected it')
    .with('lapsed', () => 'Nobody answered it in time')
    .with('ended', () => 'You ended it')
    .with('expired', () => 'Reached its end')
    .exhaustive();
}
