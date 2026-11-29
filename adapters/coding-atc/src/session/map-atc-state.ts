import type { SessionState } from '@heynixie/coding';
import { P, match } from 'ts-pattern';

// atc's session state as the coding module's, or null for a value this release does not know. A
// blocked session is waiting whatever its `kind`; a failed turn leaves a live session that takes a
// new prompt, so `error` is idle.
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
