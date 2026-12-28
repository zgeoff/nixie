import type { PolicyInput, Ruling } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

// Keep a caller's rules tied to that caller's own cause. A delegated question can approve
// this action once. A standing offer for either actor would outlive the delegation.
export function pickDelegatedRuling(
  input: PolicyInput,
  callers: readonly Pick<PolicyInput, 'actor' | 'cause'>[],
  judge: (input: PolicyInput) => Ruling,
): Ruling {
  const recipient = judge(input);

  if (callers.length === 0 || recipient.kind === 'deny') {
    return recipient;
  }

  const decisions = [
    { actor: input.actor, ruling: recipient },
    ...callers.map((caller) => ({
      actor: caller.actor,
      ruling: judge({ ...input, actor: caller.actor, cause: caller.cause }),
    })),
  ];

  const refusal = decisions.find((entry) => entry.ruling.kind === 'deny');

  if (refusal !== undefined) {
    return refusal.ruling;
  }

  const questions = decisions.flatMap((entry) =>
    entry.ruling.kind === 'ask' ? [entry.ruling] : [],
  );

  // A rule that binds more than one of them is credited once.
  const credits = [
    ...new Map(
      decisions.flatMap((entry) =>
        entry.ruling.reason.credits.map((credit) => [credit.item.id, credit] as const),
      ),
    ).values(),
  ];

  const text = decisions
    .map((entry) => `${entry.actor.label}: ${entry.ruling.reason.text}`)
    .join('\n');

  const [first] = questions;

  if (first === undefined) {
    return { kind: 'allow', reason: { text, credits } };
  }

  const deadlines = questions.flatMap((question) => question.expiresAtMs ?? []);
  const details = first.reason.detail;
  const tap = isRecord(details) ? details['answerTakes'] : undefined;

  return {
    kind: 'ask',
    reason: { text, credits, ...(tap === undefined ? {} : { detail: { answerTakes: tap } }) },
    ...(deadlines.length === 0 ? {} : { expiresAtMs: Math.min(...deadlines) }),
  };
}
