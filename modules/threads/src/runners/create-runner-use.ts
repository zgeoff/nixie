import { useKey } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { THREADS_SERVICE } from '../constants.ts';
import { attachKey } from '../service/attach-key.ts';
import type { Attachable } from '../service/attach-key.ts';
import { createAttachment } from '../service/create-attachment.ts';
import type { OwnThreads, RunnerOptions } from '../types.ts';
import { runnerKey } from './runner-key.ts';
import type { Runnable } from './runner-key.ts';

// Runs the feature's threads, and gives the feature what it does with its own. List the result in
// the feature's uses.
export function createRunnerUse<S extends Scope>(
  options: RunnerOptions<S>,
): OwnThreads & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Runnable<S> {
  const attachment = createAttachment<UseBinding<S>>();
  const getFeature = () => attachment.getBinding().feature;

  return {
    service: THREADS_SERVICE,
    open: (wired, thread) => attachment.getPorts().open(wired, getFeature(), thread),
    finish: (wired, threadID, after) =>
      attachment.getPorts().finish(wired, { feature: getFeature(), threadID, leave: after.leave }),
    readWaiting: (wired, threadID) => attachment.getPorts().readWaiting(wired, threadID),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [runnerKey]: { options, getBinding: attachment.getBinding },
  };
}
