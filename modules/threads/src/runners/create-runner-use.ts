import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse, SubjectRef, UseBinding } from '@heynixie/kernel';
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
    open: (wired, thread) =>
      attachment.getPorts().open(wired, {
        feature: getFeature(),
        thread,
        followsStarter: options.followsStarter === true,
      }),
    begin: (wired, threadID, run) =>
      attachment.getPorts().begin(wired, { feature: getFeature(), threadID, run }),
    finish: (wired, threadID, after) =>
      attachment.getPorts().finish(wired, { feature: getFeature(), threadID, leave: after.leave }),
    stop: async (wired, threadID, after) => {
      const binding = attachment.getBinding();

      const run = await attachment
        .getPorts()
        .stop(wired, { feature: binding.feature, threadID, leave: after.leave });

      // A run is the feature's own subject, so the stop goes through the feature's transaction, the
      // same one that took the run out of the thread's cause.
      if (run !== null && isOwnSubject(run, binding)) {
        await binding.runPort(wired, (tx) => tx.stopCause(run));
      }

      return run;
    },
    interrupt: (wired, threadID, interrupt) =>
      attachment.getPorts().interrupt(wired, getFeature(), threadID, interrupt),
    lookAgain: (wired, threadID) => attachment.getPorts().lookAgain(wired, threadID),
    readWaiting: (wired, threadID) => attachment.getPorts().readWaiting(wired, threadID),
    countWaits: (wired, threadID) =>
      attachment.getPorts().readWaitCount(wired, getFeature(), threadID),
    stopEndlessWaits: (wired, threadID) =>
      attachment.getPorts().stopEndlessWaits(wired, getFeature(), threadID),
    readAllowed: (wired, threadID) => attachment.getPorts().readAllowed(wired, threadID),
    readRecord: (wired, threadID, query) =>
      attachment.getPorts().readRecord(wired, getFeature(), { threadID, query }),
    forgetMessage: (wired, threadID, messageID) =>
      attachment.getPorts().forgetMessage(wired, { feature: getFeature(), threadID, messageID }),
    [serviceUseMark]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [runnerKey]: { options, getBinding: attachment.getBinding },
  };
}

function isOwnSubject<S extends Scope>(
  subject: SubjectRef,
  binding: UseBinding<S>,
): subject is SubjectRef & { readonly type: S['subjects'] } {
  return subject.type.startsWith(`${binding.feature}.`);
}
