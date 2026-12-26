import { toServerAddress } from '../address/to-server-address.ts';
import type { ConnectedServer, ListedTool, OfferedTool, SignInAccess } from '../types.ts';

// The orchard server, signed in to and not listed yet, with what the test changes.
export function buildConnectedServer(changed: Partial<ConnectedServer> = {}): ConnectedServer {
  return {
    name: 'orchard',
    about: null,
    id: 'server-1',
    address: toServerAddress('https://orchard.example/mcp', null),
    addressSeq: 1,
    access: buildSignInAccess({ tokenRef: 'token-1' }),
    coveredBy: null,
    listing: null,
    listingID: null,
    toolSeqs: new Map(),
    gone: [],
    isUnhealthy: false,
    ...changed,
  };
}

// A tool that takes nothing and says nothing of itself.
export function buildListedTool(changed: Partial<ListedTool> = {}): ListedTool {
  return {
    name: 'prune',
    description: 'Prunes a tree.',
    inputSchema: { type: 'object' },
    outputSchema: null,
    hints: null,
    isReadOnly: false,
    isUndoable: false,
    hasOddHints: false,
    ...changed,
  };
}

// The same tool, as nixie offers it with no correction.
export function buildOfferedTool(changed: Partial<OfferedTool> = {}): OfferedTool {
  return { ...buildListedTool(), listedInput: { type: 'object' }, correction: null, ...changed };
}

// A way to sign in that nobody has used yet.
export function buildSignInAccess(changed: Partial<SignInAccess> = {}): SignInAccess {
  return {
    clientID: 'nixie-orchard',
    scopes: ['trees.read'],
    site: null,
    begun: null,
    tokenRef: null,
    isEnded: false,
    ...changed,
  };
}
