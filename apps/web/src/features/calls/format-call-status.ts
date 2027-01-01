import { match } from 'ts-pattern';
import type { CallSnapshot } from './types.ts';

// What the call is doing, for the thread's page and the bar.
export function formatCallStatus(
  snapshot: Pick<CallSnapshot, 'phase' | 'isUnstable' | 'isMissed'>,
): string {
  return match(snapshot)
    .with({ phase: 'idle' }, () => 'No call')
    .with({ phase: 'asking' }, () => 'Waiting for the microphone')
    .with({ phase: 'starting' }, () => 'Starting the call')
    .with({ phase: 'connecting' }, () => 'Connecting')
    .with({ phase: 'reconnecting' }, () => 'Reconnecting')
    .with({ phase: 'ending' }, () => 'Hanging up')
    .with({ phase: 'ended' }, () => 'Call ended')
    .with({ phase: 'refused' }, () => 'The call did not start')
    .with({ phase: 'live', isMissed: true }, () => 'Missed that · please repeat')
    .with({ phase: 'live', isUnstable: true }, () => 'Connection unstable')
    .with({ phase: 'live' }, () => 'Connected')
    .exhaustive();
}
