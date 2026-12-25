import type { Effect, Policy } from '@heynixie/kernel';

// A policy that asks about whatever the assistant does that counts as the effect, and allows the rest.
export function askAbout(effect: Effect): Policy {
  const reason = { text: `you are asked about ${effect}`, credits: [] };

  return (_wired, input) =>
    Promise.resolve({
      kind: input.actor.id === 'assistant' && input.effects.includes(effect) ? 'ask' : 'allow',
      reason,
    });
}
