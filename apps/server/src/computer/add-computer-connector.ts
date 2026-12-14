import type { Admission } from '@heynixie/actions';
import type { ComputerTools } from '@heynixie/connectors/computer';
import {
  computerToolNames,
  legacyComputerToolNames,
  takeoverGuardedTools,
} from '@heynixie/connectors/computer';
import { buildHeldToolReader } from '../action/build-held-tool-reader';
import type { ActionConnectors } from '../types';

const noAdmission: Admission = { run: (work) => work(), release: () => {} };

// The queued computer tools need the browser and the shell, which the other actions' tests have no
// use for, so the part adds their connector after the queue is built. An action queued under an old
// tool name still waits in the queue, so the connector answers to those names too.
export function addComputerConnector<Actions extends ActionConnectors>(
  actions: Actions,
  computer: ComputerTools | null,
): Actions & ActionConnectors {
  if (computer === null) {
    return actions;
  }

  const queued = computerToolNames.filter((name) =>
    computer.tools.some((tool) => tool.name === name && tool.execution === 'queued'),
  );

  return {
    ...actions,
    readHeldToolPrefixes: buildHeldToolReader(actions.readHeldToolPrefixes, () =>
      computer.takeover.isHeld() ? collectGuardedPrefixes() : [],
    ),
    admitTool: (tool) =>
      collectGuardedPrefixes().some((prefix) => tool.startsWith(prefix))
        ? computer.takeover.admit()
        : noAdmission,
    connectors: new Map([
      ...actions.connectors,
      ...[...queued, ...legacyComputerToolNames].map((name) => [name, computer.connector] as const),
    ]),
  };
}

const computerPrefix = 'computer.';

// the computer's own tools, and the tools that features list because they act on its desktop
function collectGuardedPrefixes(): readonly string[] {
  return [computerPrefix, ...takeoverGuardedTools.list()];
}
