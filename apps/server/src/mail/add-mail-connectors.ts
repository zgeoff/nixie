import { buildMailConnectors } from '@heynixie/mail';
import type { MailToolContext } from '@heynixie/mail';
import type { ActionConnectors } from '../types';
import type { ServerMail } from './create-server-mail';

export function addMailConnectors<Actions extends ActionConnectors>(
  actions: Actions,
  mail: ServerMail | null,
  context: MailToolContext | null,
): Actions {
  if (mail === null || context === null) {
    return actions;
  }

  return {
    ...actions,
    connectors: new Map([...actions.connectors, ...buildMailConnectors(context, mail.host)]),
  };
}
