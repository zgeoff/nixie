import type { ConnectorAction, Reconcile } from '@heynixie/connections/connector';
import { readActionFacts } from '../gmail/read-action-facts';
import type { GoogleDeps } from '../types';
import { buildDriveChangeTool } from './build-drive-change-tool';
import { buildDriveCreateTool } from './build-drive-create-tool';
import { buildDriveReadTool } from './build-drive-read-tool';
import { buildDriveSearchTool } from './build-drive-search-tool';
import { buildDriveTrashTool } from './build-drive-trash-tool';
import { checkDriveChange } from './check-drive-change';
import { driveCheckName, driveScope } from './drive-tool-names';
import { runDriveChange } from './run-drive-change';
import { runDriveCreate } from './run-drive-create';
import { runDriveTrash } from './run-drive-trash';

// Retry a create or content change only after a check for its marker. A move to trash
// has no marker, so the queue asks about an unknown outcome instead.
const writeReconcile: Reconcile = {
  kind: 'check',
  tool: driveCheckName,
  trustNegativeAfterMs: 300_000,
  onNotFound: 'retry',
};

// The Drive tools as actions of the Google connector, each needing the scope drive. A connection
// without it, such as one granted before the connector asked for full access, has them held back.
export function buildDriveActions(deps: GoogleDeps): ConnectorAction[] {
  const reads = [buildDriveSearchTool(deps), buildDriveReadTool(deps)].map(
    (tool): ConnectorAction => ({
      tool,
      scopes: [driveScope],
      reconcile: { kind: 'none' },
    }),
  );

  return [
    ...reads,
    {
      tool: buildDriveCreateTool(deps),
      scopes: [driveScope],
      reconcile: writeReconcile,
      queued: {
        reconcile: writeReconcile,
        run: (attempt) => runDriveCreate(deps, attempt),
        check: (attempt) => checkDriveChange(deps, attempt),
      },
    },
    {
      tool: buildDriveChangeTool(deps),
      scopes: [driveScope],
      reconcile: writeReconcile,
      queued: {
        reconcile: writeReconcile,
        run: (attempt) => runDriveChange(deps, attempt),
        check: (attempt) => checkDriveChange(deps, attempt),
      },
    },
    {
      tool: buildDriveTrashTool(deps),
      scopes: [driveScope],
      reconcile: { kind: 'none' },
      queued: {
        run: async (attempt) => {
          const facts = await readActionFacts(deps.log, attempt.actionID);

          return runDriveTrash(deps, attempt.arguments, facts?.callSequence ?? null);
        },
      },
    },
  ];
}
