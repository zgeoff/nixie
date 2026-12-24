import type { ShownServer } from '../types.ts';

// A server that took a key and lists one tool that only reads.
export function buildMockServer(overrides: Partial<ShownServer> = {}): ShownServer {
  return {
    name: 'orchard',
    about: null,
    url: 'https://orchard.example/mcp',
    within: null,
    access: 'key',
    signIn: null,
    trouble: null,
    isUnhealthy: false,
    asksAgainAtMs: null,
    tools: [{ name: 'count-trees', isReadOnly: true }],
    leftOut: [],
    gone: [],
    ...overrides,
  };
}
