import { P, match } from 'ts-pattern';
import type { SessionEntry, SessionState } from '../types.ts';

// The state of a session, or null for one that this release doesn't know. A failed turn leaves a
// live session that takes a new prompt, so error is idle.
export function mapATCState(state: string, harness: string | undefined): SessionState | null {
  return match({ state, harness })
    .returnType<SessionState | null>()
    .with({ state: 'working' }, () => 'running')
    .with({ state: 'blocked' }, () => 'waiting')
    .with({ state: P.union('idle', 'done', 'error') }, () => 'idle')
    .with({ state: 'exited', harness: 'suspended' }, () => 'gone')
    .with({ state: 'exited', harness: P.any }, () => 'ended')
    .otherwise(() => null);
}

// For a session that is there, whatever a later release calls its state.
export function toListedState(entry: Pick<SessionEntry, 'state' | 'lifecycle'>): SessionState {
  return mapATCState(entry.state, entry.lifecycle.harness) ?? 'running';
}
