import type { ShownServer } from '../types.ts';

// A server that you signed in to, which lists one tool that only reads.
export function buildMockServer(overrides: Partial<ShownServer> = {}): ShownServer {
  return {
    name: 'orchard',
    about: null,
    url: 'https://orchard.example/mcp',
    within: null,
    access: 'signed-in',
    signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'], isEnded: false },
    trouble: null,
    isUnhealthy: false,
    asksAgainAtMs: null,
    tools: [{ name: 'count-trees', isReadOnly: true }],
    leftOut: [],
    gone: [],
    ...overrides,
  };
}
