import type { MemoryProjection } from '@heynixie/kernel';
import { z } from 'zod';
import type { ServerTool } from './types.ts';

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

const listedTools = z.array(listedTool);
const listing = z.object({ server: z.string(), tools: listedTools });

export interface ServerList {
  readonly projection: MemoryProjection;

  // The tools that each server lists now, by the server's name.
  readonly servers: ReadonlyMap<string, readonly ServerTool[]>;
}

// What each server lists, kept in memory from the feature's own events.
export function createServerList(): ServerList {
  const servers = new Map<string, readonly ServerTool[]>();

  return {
    servers,
    projection: {
      name: 'server-list',
      kinds: ['mcp.listed', 'mcp.disconnected'],
      apply: (event) => {
        if (event.kind === 'mcp.disconnected') {
          servers.delete(event.subject.id);

          return;
        }

        const listed = listing.parse(JSON.parse(String(event.clear?.['listing'])));

        servers.set(listed.server, listed.tools);
      },
      forget: () => {},
    },
  };
}
