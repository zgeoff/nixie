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

export interface KnownTool extends ServerTool {
  readonly server: string;

  // Changes when anything the server says about the tool changes.
  readonly version: string;

  // The server lists it no more. What it was stays known, for a card or a call still open.
  readonly isGone: boolean;
}

export interface ToolList {
  readonly projection: MemoryProjection;

  // By the tool's name in nixie, such as garden.dig.
  readonly tools: ReadonlyMap<string, KnownTool>;

  // The names of those that a server lists now.
  readonly readNames: () => readonly string[];
}

// Every tool that a server ever listed, kept in memory from the feature's own events.
export function createToolList(): ToolList {
  const tools = new Map<string, KnownTool>();

  return {
    tools,
    readNames: () => [...tools].flatMap(([name, tool]) => (tool.isGone ? [] : [name])),
    projection: {
      name: 'tool-list',
      kinds: ['mcp.listed'],
      apply: (event) => {
        const listed = listing.parse(JSON.parse(String(event.clear?.['listing'])));

        for (const [name, tool] of tools) {
          if (tool.server === listed.server) {
            tools.set(name, { ...tool, isGone: true });
          }
        }

        for (const tool of listed.tools) {
          tools.set(`${listed.server}.${tool.name}`, {
            ...tool,
            server: listed.server,
            version: JSON.stringify(tool),
            isGone: false,
          });
        }
      },
      forget: () => {},
    },
  };
}
