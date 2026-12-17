import type { ActionConnectors } from '../types';
import type { MailRuntime } from './mail-feature';

export function addMailConnectors<Actions extends ActionConnectors>(
  actions: Actions,
  mail: MailRuntime | null,
): Actions {
  if (mail === null) {
    return actions;
  }

  return {
    ...actions,
    connectors: new Map([...actions.connectors, ...mail.connectors]),
  };
}
