import type { ServiceContext } from '../service-context';
import type { ToolScope } from '../types';
import { collectHeldBackToolNames } from './collect-held-back-tool-names';
import { readMissing } from './list-connections';
import { openConnectionValues } from './open-connection-values';
import { pickConnectionStatus } from './pick-connection-status';
import { readConnectionRows } from './read-connection-rows';

// The tools held back and the live connections, read as each tool list and call is served. It reads
// the rows once, and opens the values of the live ones only.
export async function readToolScope(context: ServiceContext): Promise<ToolScope> {
  const rows = await readConnectionRows(context.log);

  const enabled = rows.filter((row) => row.binding === 'enabled');

  const live = enabled.filter(
    (row) =>
      pickConnectionStatus({
        binding: row.binding,
        status: row.status,
        isOff: row.turned_off_at !== null,
        refreshExpiresAtMs: row.refresh_expires_at,
        nowMs: context.now(),
      }) !== 'forgotten',
  );

  const opened = await openConnectionValues(context.log, live);

  return {
    heldBack: collectHeldBackToolNames(
      context.connector.actions,
      enabled.map((row) => readMissing(row)),
    ),
    connections: live.map((row) => {
      const values = opened.get(row.connection_id);

      return {
        connection: row.short_id,
        label: values?.label ?? row.connector_id,
        account: values?.account?.email ?? '',
      };
    }),
  };
}
