import type { ActAnswer, HostAction } from '@heynixie/contract/host';
import { isOneOf } from '@zgeoff/std';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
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
      .with({ kind: 'refused' }, (refused) => describeRefusal(refused.refusal, refused.sentence))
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
      .with({ kind: 'stopped', hasBegun: false }, () => ({
        kind: 'refused',
        reason: 'stopped',
        detail: 'nixie stopped before it ran this command. Run it again once nixie has started.',
      }))
      .with({ kind: 'stopped' }, () => ({
        kind: 'unfinished',
        detail:
          "nixie stopped partway through this command, so part of it may have run, and nixie won't finish it on its own. Once nixie has started, check what the command was meant to change before you run it again.",
      }))

      // it may still go out, so this is no refusal
      .with({ kind: 'sending' }, () => ({
        kind: 'unfinished',
        detail:
          'nixie is still sending it. Look for the result in Activity in the web app before you run the command again.',
      }))
      .with({ kind: 'sent' }, (sent) => toSentAnswer(sent.outcome))

      // the host's own request waits for no answer, comes from no other work and takes no key
      .with(
        {
          kind: P.union('rejected', 'withdrawn', 'expired', 'unreachable', 'revoked', 'diverged'),
        },
        (other) => {
          throw new Error(`${operation} answered ${other.kind}`);
        },
      )
      .exhaustive()
  );
}

const codedRefusal = z.object({ code: z.string() });

// What each refusal that comes with no sentence of its own means, by its code.
const REFUSAL_WORDS: Readonly<Record<string, string>> = {
  missing: 'nothing has that ID',
  ended: 'it has already ended',
};

function describeRefusal(refusal: unknown, sentence: string | undefined): ActAnswer {
  const code = codedRefusal.safeParse(refusal).data?.code;
  const words = code === undefined ? undefined : REFUSAL_WORDS[code];

  return {
    kind: 'refused',
    reason: code ?? 'refused',
    detail: sentence ?? words ?? JSON.stringify(refusal),
  };
}

type SentOutcome = Extract<
  Awaited<ReturnType<NixieHost['hostCommands']['actByName']>>,
  { kind: 'sent' }
>['outcome'];

function toSentAnswer(outcome: SentOutcome): ActAnswer {
  return match(outcome)
    .returnType<ActAnswer>()
    .with({ kind: 'done' }, (done) => ({ kind: 'done', value: done.sent }))
    .with({ kind: P.union('failed', 'abandoned'), mayHaveGone: true }, () => ({
      kind: 'unfinished',
      detail:
        "nixie won't try this again, and doesn't know whether it went through. Check before you run the command again.",
    }))
    .with({ kind: 'failed' }, (failed) => ({
      kind: 'refused',
      reason: 'failed',
      detail: `nixie couldn't send it, and nothing went out. The reason: ${failed.reason}`,
    }))
    .with({ kind: 'abandoned' }, () => ({
      kind: 'refused',
      reason: 'abandoned',
      detail: 'this was called off before nixie sent it, so nothing went out.',
    }))
    .with({ kind: 'unknown' }, () => ({
      kind: 'unfinished',
      detail:
        "nixie doesn't know yet whether it went through. Look in Approvals and Activity in the web app before you run the command again.",
    }))
    .exhaustive();
}
