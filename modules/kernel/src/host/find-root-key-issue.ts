import type { HostPlan } from '../types.ts';

const ISSUE =
  'the plan leaves the root key in what it scrubs: give rootKeyTexts to the vault, and pass its scrubText and scrubPayload in the plan';

// Why the plan would let the root key through to a model, a caller or the log, or null. It tries each
// form of the key on the plan's own functions, and never names one.
export function findRootKeyIssue(
  rootKeyTexts: readonly string[],
  plan: Pick<HostPlan<readonly []>, 'scrubPayload' | 'scrubText'>,
): string | null {
  const isLeft = rootKeyTexts.some((text) => {
    const payload = plan.scrubPayload({ kind: 'kernel.root-key', clear: {}, payload: { text } });

    return plan.scrubText(text).includes(text) || JSON.stringify(payload).includes(text);
  });

  return isLeft ? ISSUE : null;
}
