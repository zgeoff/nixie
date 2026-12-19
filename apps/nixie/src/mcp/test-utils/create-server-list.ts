import type { MemoryProjection } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerEvent, ServerTool } from './types.ts';

const jsonObject = z.record(z.string(), z.json());

export const listedTool = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: jsonObject,
  annotations: z
    .object({
      readOnlyHint: z.boolean().exactOptional(),
      destructiveHint: z.boolean().exactOptional(),
      idempotentHint: z.boolean().exactOptional(),
    })
    .exactOptional(),
});

// A kind of event the server can tell of, and how it can be narrowed.
export const listedEvent = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: jsonObject,
});

const listedTools = z.array(listedTool);
const listedEvents = z.array(listedEvent);

const listing = z.object({
  server: z.string(),
  tools: listedTools,
  events: listedEvents.optional(),
});

export interface ServerList {
  readonly projection: MemoryProjection;

  // The tools that each server lists now, by the server's name.
  readonly servers: ReadonlyMap<string, readonly ServerTool[]>;
  readonly events: ReadonlyMap<string, readonly ServerEvent[]>;
}

// What each server lists, kept in memory from the feature's own events.
export function createServerList(): ServerList {
  const servers = new Map<string, readonly ServerTool[]>();
  const events = new Map<string, readonly ServerEvent[]>();

  return {
    servers,
    events,
    projection: {
      name: 'server-list',
      kinds: ['mcp.listed', 'mcp.disconnected'],
      apply: (event) => {
        if (event.kind === 'mcp.disconnected') {
          servers.delete(event.subject.id);
          events.delete(event.subject.id);

          return;
        }

        const listed = listing.parse(JSON.parse(String(event.clear?.['listing'])));

        servers.set(listed.server, listed.tools);
        events.set(listed.server, listed.events ?? []);
      },
      forget: () => {},
    },
  };
}
