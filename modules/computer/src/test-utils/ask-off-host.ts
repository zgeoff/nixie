import type { Policy } from '@heynixie/kernel';

// Asks about a change of the assistant that reaches any place but the host, and allows the rest.
export function askOffHost(host: string): Policy {
  return (_wired, input) => {
    const places = input.impact.destinations;
    const isKnown = places.length > 0 && places.every((place) => place.id === host);
    const isAsked = input.actor.id === 'assistant' && input.impact.changesData && !isKnown;

    return Promise.resolve({
      kind: isAsked ? 'ask' : 'allow',
      reason: { text: `it changes a place other than ${host}`, credits: [] },
    });
  };
}
