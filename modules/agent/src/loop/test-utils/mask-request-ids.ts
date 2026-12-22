import type { ModelRequest } from '../../types.ts';

// Two runs of one script draw different IDs, so each cache key becomes the place it first came in,
// and no element shows its ID.
export function maskRequestIDs(requests: readonly ModelRequest[]) {
  const keys = [...new Set(requests.map((request) => request.cacheKey))];

  return requests.map((request) => ({
    cacheKey: keys.indexOf(request.cacheKey),
    system: request.system,
    tools: request.tools,
    messages: request.messages.map((message) =>
      message.role === 'user' ? message.text.replaceAll(/ id="[^"]*"/gu, '') : message,
    ),
  }));
}
