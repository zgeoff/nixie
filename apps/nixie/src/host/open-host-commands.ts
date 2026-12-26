import type { BackupAnswer } from '@heynixie/contract/host';
import type { HostCommands } from '@heynixie/local-server';
import { runStageOperation } from '../backup/run-stage-operation.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { resolveItemIDs } from './resolve-item-ids.ts';
import { runHostAction } from './run-host-action.ts';
import { runLogExport } from './run-log-export.ts';

// The operator's commands on a host that runs, which act as the host commands' own actor. A backup is
// machine work, so it runs no operation.
export function openHostCommands(
  nixie: Pick<NixieHost, 'host' | 'hostCommands' | 'health' | 'recordReceipts'>,
  backup: (folder: string) => Promise<BackupAnswer>,
): HostCommands {
  const hostCommands = nixie.hostCommands;

  return {
    issueCode: async () => {
      const issued = await hostCommands.act('devices.issue-operator-code', {});

      if (issued.kind !== 'done') {
        throw new Error(`devices.issue-operator-code answered ${issued.kind}`);
      }

      return { code: issued.value.code, expiresAtMs: issued.value.expiresAtMs };
    },
    readHealth: nixie.health.readReport,
    backup,
    stageBackup: () => runStageOperation(nixie),
    exportLog: (path) => runLogExport(hostCommands, path),
    act: async (action) => {
      const resolved = await resolveItemIDs(nixie.host.shortIDs, action);

      return runHostAction(hostCommands, resolved);
    },
  };
}
