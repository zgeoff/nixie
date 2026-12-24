import { match } from 'ts-pattern';

// Why a sign-in whose time ran out ended, in words for the user.
export function pickOverReason(state: 'asked' | 'waiting'): string {
  return match(state)
    .with('asked', () => 'No code came. Connect again.')
    .with('waiting', () => 'The code ran out before you typed it. Connect again.')
    .exhaustive();
}
