import type { Worker } from '@heynixie/kernel';
import { MCP_KINDS, SERVER_SUBJECT_TYPE } from '../constants.ts';
import type { Keys, MCPScope } from '../types.ts';
import { listTools } from '../wire/list-tools.ts';
import type { ServerList } from './create-server-list.ts';

const EVERY_MS = 60 * 60_000;

// Flat, because a server that never answers must not hold up one that was connected since.
const BACK_OFF_MS = 60_000;

// Lists the tools of each server once, after it is connected. The user's own action stands in for
// their answer when the rules would ask about the place.
export function buildToolLister(list: ServerList, keys: Pick<Keys, 'seal'>): Worker<MCPScope> {
  const collectUnlisted = () => list.list().filter((server) => server.tools === null);

  return {
    name: 'list-tools',
    everyMs: EVERY_MS,
    backOffMs: BACK_OFF_MS,
    wakesOn: { kinds: [MCP_KINDS.connected] },
    reaches: () =>
      collectUnlisted().map((server) => ({
        origin: server.address.origin,
        coveredBy: server.connectedBy,
      })),
    work: async (context) => {
      const failures: unknown[] = [];

      for (const server of collectUnlisted()) {
        if (context.closing.aborted) {
          return;
        }

        try {
          const line = {
            url: server.address.url,
            network: context.network,
            key: keys.seal(server.keyRef),
          };

          const tools = await listTools(line, context.signal);

          await context.write((tx) =>
            tx.append({
              kind: MCP_KINDS.listed,
              subject: { type: SERVER_SUBJECT_TYPE, id: server.connectionID },
              payload: { tools: [...tools] },
            }),
          );
        } catch (error) {
          failures.push(error);
        }
      }

      const [first] = failures;

      if (first !== undefined) {
        throw first;
      }
    },
  };
}
