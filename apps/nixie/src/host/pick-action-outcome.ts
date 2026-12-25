import type { HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';

export type ActionOutcome =
  | { readonly kind: 'done'; readonly value: unknown }
  | { readonly kind: 'refused'; readonly line: string };

// What a host command prints of an action it asked the running nixie for: the operation's own answer,
// or the one line that says why there is none.
export function pickActionOutcome(
  requested: LongHostAnswer<HostActionAnswer>,
  socketPath: string,
): ActionOutcome {
  return match(requested)
    .returnType<ActionOutcome>()
    .with({ kind: 'answered', answer: { kind: 'done' } }, (answered) => ({
      kind: 'done',
      value: answered.answer.value,
    }))
    .with({ kind: 'answered', answer: { kind: 'asked' } }, () =>
      buildRefusal('asked', 'your rules ask before this, so answer the card in the browser'),
    )
    .with({ kind: 'answered', answer: { kind: 'refused' } }, (answered) =>
      buildRefusal(answered.answer.reason, answered.answer.detail),
    )
    .with({ kind: 'not-running' }, () =>
      buildRefusal('not-running', `no nixie answers at ${socketPath}; run nixie start first`),
    )
    .with({ kind: 'failed' }, (failed) => buildRefusal('failed', `nixie answered ${failed.detail}`))
    .with({ kind: 'cut-off' }, (cut) =>
      buildRefusal('cut-off', `nixie stopped answering, and may have acted already: ${cut.detail}`),
    )
    .with({ kind: 'unfinished' }, () =>
      buildRefusal('unfinished', 'nixie took this on, and still works on it'),
    )
    .exhaustive();
}

function buildRefusal(reason: string, detail: string): ActionOutcome {
  return { kind: 'refused', line: `refused ${reason}: ${detail}` };
}
