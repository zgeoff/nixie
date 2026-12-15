import { makeRetireOneShot } from '@heynixie/definitions';
import { readDefinitionTaskInTransaction } from '@heynixie/tasks/task';
import type { TriggerCoreContext } from '@heynixie/triggers/source';
import { collectProviders } from '../feature/collect-providers';
import { readOwnerEmails } from '../mail/read-owner-emails';
import type { ServerParts } from '../types';
import { buildServerWakeSources } from './build-server-wake-sources';

// What the core of the trigger sources gives each source: where it delivers, and how it reads and
// retires what it woke.
export function buildTriggerCore(parts: ServerParts): TriggerCoreContext {
  return {
    log: parts.context.log,
    wakeSources: buildServerWakeSources(collectProviders(parts.apiContext.features)),
    clock: parts.context.clock,
    definitions: parts.context.definitions,
    logEvent: parts.log,
    readOwnerEmails: (tx) => readOwnerEmails(parts.context.log, tx),
    readDefinitionTask: readDefinitionTaskInTransaction,
    retireOneShot: makeRetireOneShot(parts.context),
  };
}
