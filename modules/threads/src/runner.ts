import { useKey } from '@heynixie/kernel';
import type { Scope, ServiceUse, SubjectRef, UseBinding, WriteTx } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { THREADS_SERVICE } from './constants.ts';
import { createAttachment } from './create-attachment.ts';
import { runnerKey } from './runner-key.ts';
import type { Runnable } from './runner-key.ts';
import type { OwnThreads, RunnerOptions } from './types.ts';

// Runs the feature's threads, and gives the feature what it does with its own. List the result in
// the feature's uses.
export function runner<S extends Scope>(
  options: RunnerOptions<S>,
): OwnThreads & ServiceUse<typeof THREADS_SERVICE, S> & Attachable & Runnable<S> {
  const attachment = createAttachment<UseBinding<S>>();
  const feature = () => attachment.readBinding().feature;

  return {
    service: THREADS_SERVICE,
    open: (wired, thread) =>
      attachment.readPorts().open(wired, { feature: feature(), kind: feature() }, thread),
    begin: (wired, threadID, run) => attachment.readPorts().begin(wired, feature(), threadID, run),
    finish: (wired, threadID, after) =>
      attachment.readPorts().end(wired, {
        feature: feature(),
        threadID,
        leave: after.leave,
        isStop: false,
      }),
    stop: async (wired, threadID, after) => {
      const binding = attachment.readBinding();
      const ports = attachment.readPorts();

      const run = await ports.readRun(wired, threadID);

      // The run is the feature's own subject, so the stop goes through the feature's transaction.
      if (run !== null && isOwnSubject<S>(run, binding.feature)) {
        await binding.runPort(wired, (tx) => tx.stopCause(run));
      }

      await ports.end(wired, {
        feature: binding.feature,
        threadID,
        leave: after.leave,
        isStop: true,
      });
    },
    interrupt: (wired, threadID) => attachment.readPorts().interrupt(wired, threadID),
    readWaiting: (wired, threadID) => attachment.readPorts().readWaiting(wired, threadID),
    readAsking: (wired, threadID) => attachment.readPorts().readAsking(wired, threadID),
    readReach: (wired, threadID) => attachment.readPorts().readReach(wired, threadID),
    readRecord: (wired, threadID, query) =>
      attachment.readPorts().readRecord(wired, threadID, query),
    forgetMessage: (wired, threadID, messageID) =>
      attachment.readPorts().forgetMessage(wired, threadID, messageID),
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, types: {} },
    [runnerKey]: { options, readBinding: attachment.readBinding },
  };
}

type OwnSubject<S extends Scope> = Parameters<WriteTx<S>['stopCause']>[0];

function isOwnSubject<S extends Scope>(
  subject: SubjectRef,
  feature: string,
): subject is OwnSubject<S> & SubjectRef {
  return subject.type.startsWith(`${feature}.`);
}
