import { defineFeature } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { buildConnect } from './operations/build-connect.ts';
import { buildDisconnect } from './operations/build-disconnect.ts';
import { buildToolLister } from './servers/build-tool-lister.ts';
import { createServerList } from './servers/create-server-list.ts';

export interface MCPOptions {
  // Who may use the tools of the servers, by the caller names of the capabilities table.
  readonly usableBy: readonly string[];

  // Times each listing.
  readonly clock: Clock;
}

// The MCP servers that the user connected. Each is a feature that this one brings while nixie runs.
export function createMCP(options: MCPOptions) {
  const kit = defineFeature<object>()({
    name: 'mcp',

    // A forget would leave the key behind, so a server is disconnected instead.
    subjects: { server: { shortIDPrefix: 'mcp', neverForgotten: true } },
    migrations: [],
    uses: { keys: secrets.use({ type: 'key' }) },
  });

  const keys = kit.uses.keys;
  const list = createServerList(keys);

  const feature = kit.feature({
    operations: {
      'mcp.connect': kit.operation(buildConnect(list, keys)),
      'mcp.disconnect': kit.operation(buildDisconnect(list, keys)),
    },
    features: list.features,
    usableBy: options.usableBy,
    inMemory: [list.projection],
    workers: [kit.worker(buildToolLister(list, keys, options.clock))],
  });

  return { feature };
}
