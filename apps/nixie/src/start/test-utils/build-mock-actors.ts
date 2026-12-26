import type { Actors } from '../types.ts';

// The installation's actors as plain values, for a test that builds the features without
// installing them.
export function buildMockActors(): Actors {
  return {
    owner: { id: 'actor-owner', label: 'you' },
    assistant: { id: 'actor-assistant', label: 'the assistant' },
    host: { id: 'actor-host', label: 'the host' },
    'sign-in': { id: 'actor-sign-in', label: 'sign-in' },
    reader: { id: 'actor-reader', label: 'a reader' },
    screen: { id: 'actor-screen', label: 'a wall screen' },
  };
}
