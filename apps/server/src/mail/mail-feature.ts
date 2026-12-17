import type { Logger } from '@heynixie/logger';
import type { MailHTMLReader, MailToolContext } from '@heynixie/mail';
import {
  buildMailConnectors,
  buildMailSource,
  buildMailTools,
  mailMessagesProjection,
} from '@heynixie/mail';
import type { TasksContext } from '@heynixie/tasks/task';
import invariant from 'tiny-invariant';
import { buildFeature } from '../feature/build-feature';
import { buildMailPorts } from './build-mail-ports';
import type { ServerMailOptions } from './create-server-mail';
import { createServerMail } from './create-server-mail';
import { readOwnerEmails } from './read-owner-emails';

export const mailFeature = buildFeature(
  {
    id: 'mail',
    history: { projections: [mailMessagesProjection] },
    start: startMail,
  },
  {
    name: 'mail',
    needs: ['inputs', 'context'],
    buildDependencies: (get) => {
      const options = get('inputs').options;
      const tasks = get('context').apiContext;

      return [
        {
          config: options.config,
          credentials: options.credentials,
          dataDir: options.config.server.dataDir,
          now: () => tasks.clock.now(),
        },
        tasks,
        options.log,
      ];
    },
  },
);

export type MailRuntime = Awaited<ReturnType<typeof startMail>>;

function startMail(options: ServerMailOptions, tasks: TasksContext, logEvent: Logger) {
  const mail = createServerMail(options);

  invariant(mail !== null, 'the mail part starts only with a mail section');

  const context: MailToolContext = {
    log: tasks.log,
    clock: tasks.clock,
    definitions: tasks.definitions,
    settings: mail.settings,
    logEvent,
    tasks,
    ports: buildMailPorts(tasks.log),
    readOwnerEmails: (tx) => readOwnerEmails(tasks.log, tx),
  };

  return Promise.resolve({
    memory: mail.memory,
    buildTools: (reader: MailHTMLReader) => buildMailTools(context, reader),
    connectors: buildMailConnectors(context, mail.host),
    source: buildMailSource(context, mail.host),
  });
}
