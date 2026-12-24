import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import type { Keys, MCPScope } from '../types.ts';

const disconnectInput = z.strictObject({
  server: z.string().describe('What the server is called, such as garden.'),
});

// Its key and its tools go in this commit.
export function buildDisconnect(
  list: ServerList,
  keys: Keys,
): Operation<MCPScope, z.output<typeof disconnectInput>, boolean> {
  return {
    description: 'Disconnects an MCP server. Its tools go at once, and nixie erases its key.',
    input: disconnectInput,
    output: z.boolean().describe('Whether it was connected.'),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
    }),
    describe: (input) => ({ sentence: `Disconnect the server ${input.server}`, fields: [] }),
    apply: async (tx, input) => {
      const servers = list.list().filter((server) => server.name === input.server);

      for (const server of servers) {
        await keys.remove(tx, server.keyRef);

        await tx.append({
          kind: MCP_KINDS.disconnected,
          subject: { type: SERVER_SUBJECT_TYPE, id: server.connectionID },
        });
      }

      return done(servers.length > 0);
    },
  };
}
