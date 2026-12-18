import { useKey } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { runner } from '@heynixie/threads';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { AGENT_SERVICE } from './constants.ts';
import { createAttachment } from './create-attachment.ts';
import type { ModelThreads, ModelThreadsOptions } from './types.ts';

// Runs the threads of one kind on a model. The runner is the feature's own, so each step commits in
// the feature's transaction, and the loop keeps its transcript inside that one.
export function modelThreads<S extends Scope>(
  options: ModelThreadsOptions<S>,
): ModelThreads & ServiceUse<typeof AGENT_SERVICE, S> & Attachable {
  const attachment = createAttachment<UseBinding<S>>();

  const running = runner<S>({
    kind: options.kind,
    slots: options.slots,
    ...(options.woken === undefined ? {} : { woken: options.woken }),
    step: (step) =>
      attachment.readPorts().runTurns(step, { hooks: options, binding: attachment.readBinding() }),
  });

  return {
    ...running,
    service: AGENT_SERVICE,
    runsOn: running,
    eraseTranscript: (wired, threadID) => attachment.readPorts().eraseTranscript(wired, threadID),
    readIdleSinceMs: (wired, threadID) => attachment.readPorts().readIdleSinceMs(wired, threadID),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach },
  };
}
