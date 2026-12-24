import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LISTING_SUBJECT_TYPE, MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { ServerList } from '../servers/create-server-list.ts';
import type { MCPScope } from '../types.ts';
import { serverNameField } from './server-name-field.ts';
import type { AccessParts } from './write-access.ts';

const disconnectInput = z.strictObject({ server: serverNameField });

// Its key or its sign-in and its tools go in this commit.
export function buildDisconnect(
  list: ServerList,
  parts: AccessParts,
): Operation<MCPScope, z.output<typeof disconnectInput>, boolean> {
  return {
    description:
      'Disconnects a tool server. Its tools go at once, and nixie erases its key or ends its sign-in.',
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
      const server = list.findNamed(input.server);

      if (server === null) {
        return done(false);
      }

      if (server.access.kind === 'key') {
        await parts.keys.remove(tx, server.access.keyRef);
      } else if (server.access.tokenRef !== null) {
        await parts.signIns.remove(tx, server.access.tokenRef);
      }

      if (server.listingID !== null) {
        await tx.dropWords({ type: LISTING_SUBJECT_TYPE, id: server.listingID });
      }

      await tx.append({
        kind: MCP_KINDS.disconnected,
        subject: { type: SERVER_SUBJECT_TYPE, id: server.id },
      });

      return done(true);
    },
  };
}
