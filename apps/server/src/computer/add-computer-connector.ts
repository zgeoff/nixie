import type { Admission } from '@heynixie/actions';
import type { ComputerTools } from '@heynixie/connectors/computer';
import { computerToolNames, legacyComputerToolNames } from '@heynixie/connectors/computer';
import type { ActionsWithForget } from '../forget/add-log-forget';

type ComputerActionsTarget = Pick<ActionsWithForget, 'connectors'>;

type ComputerHold = Pick<ActionsWithForget, 'readHeldToolPrefixes' | 'admitTool'>;

// the tools that drive the computer: its own, and the account tools that fill a page in its browser
const takeoverHeldPrefixes = ['computer.', 'account.'];
const noAdmission: Admission = { run: (work) => work(), release: () => {} };

// The queued computer tools need the browser and the shell, which the other actions' tests have no
// use for, so the part adds their connector after the queue is built. An action queued under an old
// tool name still waits in the queue, so the connector answers to those names too.
export function addComputerConnector<Actions extends ComputerActionsTarget>(
  actions: Actions,
  computer: ComputerTools | null,
): Actions & ComputerHold {
  if (computer === null) {
    return actions;
  }

  const queued = computerToolNames.filter((name) =>
    computer.tools.some((tool) => tool.name === name && tool.execution === 'queued'),
  );

  return {
    ...actions,
    readHeldToolPrefixes: () => (computer.takeover.isHeld() ? takeoverHeldPrefixes : []),
    admitTool: (tool) =>
      takeoverHeldPrefixes.some((prefix) => tool.startsWith(prefix))
        ? computer.takeover.admit()
        : noAdmission,
    connectors: new Map([
      ...actions.connectors,
      ...[...queued, ...legacyComputerToolNames].map((name) => [name, computer.connector] as const),
    ]),
  };
}
