import type { PolicyInput, Ruling } from '@heynixie/kernel';

const QUESTION_LIMIT_MS = 72 * 60 * 60 * 1000;

// The whole policy: rules are a feature, so a nixie can go without them. The host and sign-in are
// among the actors that run freely, or nobody could sign in. Each reaches only its own rows of the
// capabilities table.
export function decide(input: PolicyInput, runsFreely: ReadonlySet<string>): Ruling {
  if (runsFreely.has(input.actor.id) || !input.impact.changesData) {
    return { kind: 'allow', reason: { text: 'Reads and your own actions run.', credits: [] } };
  }

  return {
    kind: 'ask',
    reason: { text: 'A change asks.', credits: [] },
    expiresAtMs: input.atMs + QUESTION_LIMIT_MS,
  };
}
