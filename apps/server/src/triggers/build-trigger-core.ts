import { makeRetireOneShot } from '@heynixie/definitions';
import { readDefinitionTaskInTransaction } from '@heynixie/tasks/task';
import type { TriggerCoreContext } from '@heynixie/triggers/source';
import { readOwnerEmails } from '../mail/read-owner-emails';
import type { ServerParts } from '../types';

// What the core of the trigger sources gives each source: where it delivers, and how it reads and
// retires what it woke.
export function buildTriggerCore(parts: ServerParts): TriggerCoreContext {
  return {
    log: parts.context.log,
    wakeSources: parts.wakeSources,
    clock: parts.context.clock,
    definitions: parts.context.definitions,
    logEvent: parts.log,
    readOwnerEmails: (tx) => readOwnerEmails(parts.context.log, tx),
    readDefinitionTask: readDefinitionTaskInTransaction,
    retireOneShot: makeRetireOneShot(parts.context),
  };
}
