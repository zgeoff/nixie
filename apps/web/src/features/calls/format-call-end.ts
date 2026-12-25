import { match } from 'ts-pattern';
import type { CallEnd } from './types.ts';

// Who ended the call, in a sentence.
export function formatCallEnd(endedBy: CallEnd | null): string {
  return match(endedBy)
    .with('you', () => 'You hung up.')
    .with('nixie', () => 'nixie ended the call.')
    .with('allowance', () => 'The call allowance ran out.')
    .with('dropped', () => 'The connection dropped.')
    .with('missed', () => 'The call went unanswered.')
    .with('declined', () => 'The call was declined.')
    .with(null, () => 'The call ended.')
    .exhaustive();
}
