import type { ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import { defineTool } from '@heynixie/tools/definition';
import { findToolPins } from '@heynixie/tools/names';
import { z } from 'zod';
import type { ConnectorAction } from '../connector/types';
import type { Connections } from '../start-connections';
import { collectCoveredToolNames } from '../status/collect-covered-tool-names';
import type { ListedConnection } from '../types';

const connection = z.strictObject({
  id: z.string(),
  provider: z.string(),
  account: z.string().nullable(),
  services: z.array(z.string()),
  status: z.enum(['active', 'failing', 'needs_consent', 'expiring', 'disconnected']),
});

export function buildConnectionListTool(
  readConnections: () => Pick<Connections, 'list' | 'actions'> | null,
): ToolDefinition {
  return defineTool({
    name: 'connection.list',
    description:
      'Lists accounts for the services you can use. Check the status and pass the account ID ' +
      'as connection when you choose an account.',
    input: z.strictObject({}),
    output: z.strictObject({ connections: z.array(connection) }),
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { connections: 'owner_data' },
    },
    execution: 'direct',
    run: async (_call, tool) => {
      const source = readConnections();

      if (source === null) {
        return { status: 'error', message: 'Connections are not ready yet.' };
      }

      const listed = await source.list();

      const connections = collectConnections(source.actions, listed, tool.run);

      return { status: 'ok', result: { connections } };
    },
  });
}

function collectConnections(
  actions: readonly ConnectorAction[],
  listed: readonly ListedConnection[],
  run: ToolRun,
): z.infer<typeof connection>[] {
  const pins = findToolPins(run.connectionPins, 'connection.list');
  const allowed = actions.filter((action) => run.tools.includes(action.tool.name));

  return listed.flatMap((entry) => {
    const id = entry.connection;

    if (entry.status === 'forgotten' || (pins !== undefined && !pins.includes(id))) {
      return [];
    }

    const names = collectCoveredToolNames(allowed, {
      granted: entry.scopes,
      missing: entry.missing,
    });

    const services = new Set<string>();

    for (const name of names) {
      const accounts = findToolPins(run.connectionPins, name);

      if (accounts === undefined || accounts.includes(id)) {
        services.add(name.split('.')[0] ?? name);
      }
    }

    return services.size === 0
      ? []
      : [
          {
            id,
            provider: entry.connector,
            account: entry.account,
            services: [...services],
            status: entry.status,
          },
        ];
  });
}
