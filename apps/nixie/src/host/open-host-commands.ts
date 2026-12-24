import type { BackupAnswer } from '@heynixie/contract/host';
import type { HostCommands } from '@heynixie/local-server';
import { runStageOperation } from '../backup/run-stage-operation.ts';
import { openDevicesCommands } from '../devices/open-devices-commands.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { runHostAction } from './run-host-action.ts';
import { runLogExport } from './run-log-export.ts';

// The operator's commands on a host that runs, which act as the host commands' own actor. A backup is
// machine work, so it runs no operation.
export function openHostCommands(
  nixie: Pick<NixieHost, 'hostCommands' | 'health'>,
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
    stageBackup: () => runStageOperation(hostCommands),
    exportLog: (path) => runLogExport(hostCommands, path),
    ...openDevicesCommands(hostCommands),
    act: (action) => runHostAction(hostCommands, action),
  };
}
