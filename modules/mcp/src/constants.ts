// One subject for each time a server is connected, so a server that is connected again is a new one.
export const SERVER_SUBJECT_TYPE = 'mcp.server';

export const MCP_KINDS = {
  connected: 'mcp.connected',
  listed: 'mcp.listed',
  disconnected: 'mcp.disconnected',
} as const;

// The one version of the protocol that nixie speaks. It keeps no session, so each request stands alone.
export const PROTOCOL_VERSION = '2026-07-28';
