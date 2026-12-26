// One subject for each server that you connect. It keeps its ID through each change, and a server that is
// connected again is a new one.
export const SERVER_SUBJECT_TYPE = 'mcp.server';
export const SERVER_SHORT_ID_PREFIX = 'mcp';

// One subject for each listing that nixie keeps, so that the next one can drop its words.
export const LISTING_SUBJECT_TYPE = 'mcp.listing';

// What the page calls a tool that the server lists with no name.
export const NAMELESS_TOOL = 'a tool with no name';

export const MCP_KINDS = {
  connected: 'mcp.connected',
  changed: 'mcp.changed',
  signInFound: 'mcp.sign-in-found',
  signInBegan: 'mcp.sign-in-began',
  signedIn: 'mcp.signed-in',
  signInEnded: 'mcp.sign-in-ended',
  listed: 'mcp.listed',
  callAsked: 'mcp.call-asked',
  healthChanged: 'mcp.health-changed',
  disconnected: 'mcp.disconnected',
} as const;

// The protocol's current form. It keeps no session, so each request stands alone.
export const PROTOCOL_VERSION = '2026-07-28';

// The older form, which starts with a handshake. nixie offers the first.
export const OLDER_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
export const CLIENT_INFO = { name: 'nixie', version: '2' } as const;

// The page that a sign-in comes back to.
export const SERVERS_PATH = '/servers';
