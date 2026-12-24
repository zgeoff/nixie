import type { ActAnswer, HostAction } from '@heynixie/contract/host';
import { isOneOf } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { HOST_ACTIONS } from './constants.ts';

// Runs one of the operations behind a host command as the host's own actor, so the rules judge it. A
// name behind none of them gives null, though the host's capability may reach it.
export async function runHostAction(
  hostCommands: Pick<NixieHost['hostCommands'], 'actByName'>,
  action: HostAction,
): Promise<ActAnswer | null> {
  const operation = action.operation;

  if (!isOneOf(operation, HOST_ACTIONS)) {
    return null;
  }

  const result = await hostCommands.actByName(operation, action.input);

  return (
    match(result)
      .returnType<ActAnswer>()
      .with({ kind: 'done' }, (done) => ({ kind: 'done', value: done.value }))
      .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
      .with({ kind: 'refused' }, (refused) => ({
        kind: 'refused',
        detail: refused.sentence ?? JSON.stringify(refused.refusal),
      }))
      .with({ kind: 'denied' }, (denied) => ({ kind: 'refused', detail: denied.reason.text }))
      .with({ kind: 'failed' }, (failed) => ({ kind: 'refused', detail: failed.reason }))
      .with({ kind: 'invalid' }, (invalid) => ({
        kind: 'refused',
        detail: invalid.issues.map((issue) => issue.message).join('; '),
      }))
      .with({ kind: 'stopped', hasBegun: false }, () => ({
        kind: 'refused',
        detail: 'nixie stopped before it ran this command. Run it again once nixie has started.',
      }))
      .with({ kind: 'stopped' }, () => ({
        kind: 'unfinished',
        detail:
          "nixie stopped partway through this command, so part of it may have run, and nixie won't finish it on its own. Once nixie has started, check what the command was meant to change before you run it again.",
      }))

      // none of these operations sends, waits for an answer or takes a caller's key
      .with(
        {
          kind: P.union(
            'rejected',
            'withdrawn',
            'expired',
            'sending',
            'sent',
            'unreachable',
            'revoked',
            'diverged',
          ),
        },
        (other) => {
          throw new Error(`${operation} answered ${other.kind}`);
        },
      )
      .exhaustive()
  );
}
