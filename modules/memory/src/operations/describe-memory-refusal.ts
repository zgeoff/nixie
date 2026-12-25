import { match } from 'ts-pattern';
import type { MemoryRefusal } from '../types.ts';

// Why a change of memory did nothing, on the user's own pages. The refusal's message tells a model what
// to call next. A script of the assistant's reads this sentence too, so it calls nobody "you".
export function describeMemoryRefusal(refusal: MemoryRefusal): string {
  return match(refusal.code)
    .with('NOT_FOUND', () => 'The item is gone.')
    .with('STALE_VERSION', () => 'The item changed since it was read.')
    .with('UNKNOWN_SOURCE', () => 'It names a source that is unknown or forgotten.')
    .with('TEXT_TOO_LONG', () => 'The text is too long.')
    .with('INVISIBLE_CHARACTER', () => 'The text holds an invisible character.')
    .with('UNTIL_PASSED', () => 'The end time has passed.')
    .with(
      'PINNED_CORE_FULL',
      () => 'The pinned core has no room for the item. Unpin another item first.',
    )
    .with('NOT_ACTIVE', () => 'The item is retired.')
    .with('NOT_RETIRED', () => 'The item is not retired.')
    .with('UNCHANGED', () => 'The item is that way already.')
    .with('DAMAGED', () => 'nixie cannot read the item. It can still be forgotten.')
    .with('OWN_NOTES_NOT_ALLOWED', () => 'This task may not write notes about the assistant.')
    .exhaustive();
}
