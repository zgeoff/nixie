import type { Connections } from '@heynixie/connections/runtime';
import { readLiveAddressRefs } from '@heynixie/connections/runtime';
import type { DefinitionsContext, DefinitionsExportSweep } from '@heynixie/definitions';
import { readArmedReminders } from '@heynixie/reminders';
import { pickRunTools } from '@heynixie/sessions/runner';
import { recordSeedResult } from '../seed/record-seed-result';
import { buildRunToolOptions } from '../task/build-run-tool-options';
import type { ServerParts } from '../types';
import { runDefinitionsSeed } from './run-definitions-seed';

// What a runtime change of a task definition takes from the server: the check of a start, the
// queued seed of the definitions source, the in-force seed it runs in its own transaction, the
// wake of the export, and what a job's rule change card names: its run's tools and its accounts.
export function buildDefinitionsContext(
  parts: ServerParts,
  exports: DefinitionsExportSweep | null,
  connections: Pick<Connections, 'list'> | null = null,
): DefinitionsContext {
  const runTools = buildRunToolOptions(parts);

  return {
    log: parts.context.log,
    checkTaskStart: parts.tasks.checkTaskStart,
    toolNames: parts.tasks.toolNames,
    runSeed: () => runDefinitionsSeed(parts),
    inForceSeed: {
      log: parts.context.log,
      buildPolicy: parts.buildPolicy,
      readExtraArmed: readArmedReminders,
      readSelfPlaces: readLiveAddressRefs,
    },
    onSeeded: (result) => {
      recordSeedResult(parts, result);
    },
    wakeExport: () => {
      exports?.wake();
    },
    collectTaskTools: (version) => pickRunTools(version, runTools),
    readConnectionAccounts: async () => {
      const listed = connections === null ? [] : await connections.list();

      return new Map(
        listed.flatMap((connection) =>
          connection.account === null ? [] : [[connection.connection, connection.account]],
        ),
      );
    },
  };
}
