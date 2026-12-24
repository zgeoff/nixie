import type { OlderSession } from './types.ts';

export const JSON_HEADERS = {
  accept: 'application/json, text/event-stream',
  'content-type': 'application/json',
} as const;

// What each request after the handshake carries.
export function buildSessionHeaders(session: OlderSession): Record<string, string> {
  return {
    'mcp-protocol-version': session.version,
    ...(session.id === null ? {} : { 'mcp-session-id': session.id }),
  };
}
