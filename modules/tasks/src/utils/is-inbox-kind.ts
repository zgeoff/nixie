import { coreInboxKinds } from './core-inbox-kinds';
import { inboxKinds } from './inbox-kinds';

// Whether a record of the kind can be in a task's inbox. A record of any other kind never is.
export function isInboxKind(kind: string): boolean {
  return (
    coreInboxKinds.has(kind) || kind === 'trigger.task_input' || inboxKinds.byKind(kind) !== null
  );
}
