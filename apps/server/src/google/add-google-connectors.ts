import type { ConnectorAction } from '@heynixie/connectors/connector';
import { googleToolPrefixes } from '@heynixie/google';
import { buildHeldToolReader } from '../action/build-held-tool-reader';
import type { ActionConnectors } from '../types';

// The queued Gmail tools run through the action queue, which finds each by its tool name. The
// connector's reads run in the tool list and add nothing here. With Google off, an action of a
// Google tool stays pending, so the runner never fails it as an unknown tool.
export function addGoogleConnectors<Actions extends ActionConnectors>(
  actions: Actions,
  googleActions: readonly ConnectorAction[] | null,
): Actions & ActionConnectors {
  if (googleActions === null) {
    return {
      ...actions,
      readHeldToolPrefixes: buildHeldToolReader(
        actions.readHeldToolPrefixes,
        () => googleToolPrefixes,
      ),
    };
  }

  const queued = googleActions.flatMap((action) =>
    action.queued === undefined ? [] : [[action.tool.name, action.queued] as const],
  );

  return { ...actions, connectors: new Map([...actions.connectors, ...queued]) };
}
