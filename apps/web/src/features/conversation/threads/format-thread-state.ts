import { match } from 'ts-pattern';
import type { ThreadState } from './types.ts';

// How a thread's check stands, or null for a thread that has run none.
export function formatThreadState(state: ThreadState, isAskingApproval: boolean): string | null {
  return match(state)
    .with('idle', () => null)
    .with('active', () => 'Working')
    .with('waiting', () => (isAskingApproval ? 'Waiting for approval' : 'Waiting'))
    .with('finished', () => 'Finished')
    .with('failed', () => 'Failed')
    .with('stopped', () => 'Stopped')
    .exhaustive();
}
