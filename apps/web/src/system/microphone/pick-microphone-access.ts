import { match } from 'ts-pattern';
import type { MicrophoneAccess, MicrophoneEvent } from './types.ts';

const requestable: ReadonlySet<MicrophoneAccess> = new Set([
  'unknown',
  'not-asked',
  'blocked',
  'failed',
]);

export function pickMicrophoneAccess(
  access: MicrophoneAccess,
  event: MicrophoneEvent,
): MicrophoneAccess {
  return (
    match(event)
      .returnType<MicrophoneAccess>()

      // Chrome reports a change made in the site settings at any time, and the change decides over the
      // answer to a request still open.
      .with({ kind: 'permission-changed' }, (changed) => toAccess(changed.state))
      .with({ kind: 'no-devices' }, () => (access === 'checking' ? 'unavailable' : access))
      .with({ kind: 'permission-read' }, (read) =>
        access === 'checking' ? toAccess(read.state) : access,
      )
      .with({ kind: 'requested' }, () => (requestable.has(access) ? 'asking' : access))
      .with({ kind: 'granted' }, () => (access === 'asking' ? 'on' : access))

      // A browser that can't read the permission gives no way to tell a block from a closed prompt, so
      // its refusal counts as a block.
      .with({ kind: 'refused' }, (refused) =>
        access === 'asking' ? toAccess(refused.state ?? 'denied') : access,
      )
      .with({ kind: 'not-started' }, () => (access === 'asking' ? 'failed' : access))
      .exhaustive()
  );
}

function toAccess(state: PermissionState | null): MicrophoneAccess {
  return match(state)
    .returnType<MicrophoneAccess>()
    .with(null, () => 'unknown')
    .with('granted', () => 'on')
    .with('prompt', () => 'not-asked')
    .with('denied', () => 'blocked')
    .exhaustive();
}
