import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import { isOneOf } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { HOST_ACTIONS, HOST_MEMORY_ACTIONS } from '../start/constants.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';

// Rules names a refusal's reason code, and memory names it kind.
const refusalSchema = z.union([
  z.object({ code: z.string() }).transform((refusal) => refusal.code),
  z.object({ kind: z.string() }).transform((refusal) => refusal.kind),
]);

// what a refusal means when its operation gives no sentence, by its reason
const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  missing: 'nothing has that ID',
  ended: 'it has already ended',
};

// Runs one of the actions that a command may name, as the host commands' own actor, so the rules
// judge it, and says what came of it in the host contract's words.
export async function runHostAction(
  hostCommands: Pick<NixieHost['hostCommands'], 'actByName'>,
  action: HostAction,
): Promise<HostActionAnswer> {
  if (!isOneOf(action.operation, [...HOST_ACTIONS, ...HOST_MEMORY_ACTIONS])) {
    return {
      kind: 'refused',
      reason: 'unknown-action',
      detail: `no command runs ${action.operation}`,
    };
  }

  const result = await hostCommands.actByName(action.operation, action.input);

  return match(result)
    .returnType<HostActionAnswer>()
    .with({ kind: 'done' }, (done) => {
      // A field that holds undefined goes, because JSON can't carry one.
      const text = JSON.stringify(done.value);

      return { kind: 'done', value: z.json().parse(JSON.parse(text)) };
    })
    .with({ kind: 'asked' }, () => ({ kind: 'asked' }))
    .with({ kind: 'refused' }, (refused) => {
      const reason = refusalSchema.parse(refused.refusal);

      return {
        kind: 'refused',
        reason,
        detail: REFUSAL_WORDS[reason] ?? refused.sentence ?? reason,
      };
    })
    .with({ kind: 'denied' }, (denied) => ({
      kind: 'refused',
      reason: 'denied',
      detail: denied.reason.text,
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: failed.reason,
    }))
    .with({ kind: 'invalid' }, (invalid) => ({
      kind: 'refused',
      reason: 'invalid',
      detail: invalid.issues.map((issue) => issue.message).join('; '),
    }))
    .with({ kind: 'stopped' }, () => ({
      kind: 'refused',
      reason: 'failed',
      detail: 'nixie stopped before this ended. Check what it did before you retry',
    }))
    .with(P._, (other) => {
      throw new Error(`${action.operation} answered ${other.kind}`);
    })
    .exhaustive();
}
