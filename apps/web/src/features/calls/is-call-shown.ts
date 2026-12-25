import type { CallSnapshot } from './types.ts';

// Whether this tab carries a call that you can mute and hang up.
export function isCallShown(phase: CallSnapshot['phase']): boolean {
  return (
    phase === 'connecting' || phase === 'live' || phase === 'reconnecting' || phase === 'ending'
  );
}
