import type { Policy } from '@heynixie/kernel';

// Denies whatever reaches the host, and allows the rest.
export function denyHost(host: string): Policy {
  const reason = { text: `you blocked ${host}`, credits: [] };

  return (_wired, input) => {
    const isDenied = input.impact.destinations.some((place) => place.id === host);

    return Promise.resolve({ kind: isDenied ? 'deny' : 'allow', reason });
  };
}
