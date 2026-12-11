import type { Logger } from '@heynixie/logger';
import type { Harness, ModelGrantSecret } from '@heynixie/models';
import type { GuestCommand, Sandbox, SandboxAdapter, SandboxLimits } from '@heynixie/sandbox';
import { buildSandboxSpec, findKeptSandbox, removeSandboxes } from '@heynixie/sandbox';
import type { TasksContext } from '@heynixie/tasks/task';
import { conversationTaskID } from '@heynixie/tasks/task';
import { writeReplacedSession } from './write-replaced-session';

export interface ConversationSandboxSpec {
  readonly context: TasksContext;
  readonly sandboxes: SandboxAdapter;
  readonly image: string;
  readonly limits: SandboxLimits;
  readonly command: GuestCommand;
  readonly harness: Harness;

  readonly log: Logger;

  // a sandbox whose removal already runs in the background, which the conversation neither keeps
  // nor waits to remove
  readonly isAbandoned?: (sandboxID: string) => boolean;
}

export async function setupConversationSandbox(
  options: ConversationSandboxSpec,
  secret: ModelGrantSecret,
): Promise<Sandbox> {
  const spec = buildSandboxSpec({
    kind: 'conversation',
    image: options.image,
    owner: conversationTaskID,
    limits: options.limits,
    modelGrant: options.harness.buildGrant(secret),
  });

  const isAbandoned = options.isAbandoned ?? (() => false);

  const listed = await options.sandboxes.list(conversationTaskID);

  const existing = listed.filter((sandbox) => !isAbandoned(sandbox.id));
  const kept = findKeptSandbox(existing, spec);
  const replaced = existing.filter((sandbox) => sandbox !== kept);

  const target = await (kept ?? options.sandboxes.create(spec));

  await writeReplacedSession({
    ...options,
    listSessionFiles: options.harness.session?.listFiles ?? null,
    replaced,
    target,
  });

  await removeSandboxes(replaced, options.log);

  return target;
}
