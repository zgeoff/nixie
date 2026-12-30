import { serviceUseMark } from '@heynixie/kernel';
import type { Scope, ServiceUse, UseBinding } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { OwnThreads } from '@heynixie/threads';
import { AGENT_SERVICE } from '../../constants.ts';
import { attachKey } from './attach-key.ts';
import type { Attachable } from './attach-key.ts';
import { createAttachment } from './create-attachment.ts';
import type { ModelThreads, ModelThreadsOptions } from './types.ts';

// Runs the feature's threads on a model. The runner is the feature's own, so each step commits in the
// feature's transaction, and the loop keeps its transcript inside that one.
export function createModelThreadsUse<S extends Scope>(
  options: ModelThreadsOptions<S>,
): ModelThreads & ServiceUse<typeof AGENT_SERVICE, S> & Attachable {
  const attachment = createAttachment<UseBinding<S>>();

  const running: OwnThreads & ServiceUse<string, S> = threads.runners.use<S>({
    slots: options.slots,
    ...(options.userSlots === undefined ? {} : { userSlots: options.userSlots }),
    ...(options.onWoken === undefined ? {} : { onWoken: options.onWoken }),
    ...(options.runsWhileHeld === undefined ? {} : { runsWhileHeld: options.runsWhileHeld }),
    runStep: (step) =>
      attachment.getPorts().runTurns(step, {
        options,
        binding: attachment.getBinding(),
        lookAgain: running.lookAgain,
      }),
  });

  return {
    open: running.open,
    interrupt: running.interrupt,
    interruptDraft: async (wired, inboxID, post) => {
      await running.interrupt(wired, inboxID, {
        writeInterrupt: (inside) =>
          attachment.getPorts().writeDraftInterrupt(inside, inboxID, post),
      });
    },
    stopTurn: async (wired, inboxID) => {
      await running.interrupt(wired, inboxID, {
        stopsCause: true,
        writeInterrupt: async (inside) => {
          await attachment.getPorts().closeStopped(inside, {
            feature: attachment.getBinding().feature,
            threadID: inboxID,
          });

          return false;
        },
      });
    },
    lookAgain: running.lookAgain,
    readWaiting: running.readWaiting,
    countWaits: running.countWaits,
    stopEndlessWaits: running.stopEndlessWaits,
    readAllowed: running.readAllowed,
    readRecord: running.readRecord,
    forgetMessage: running.forgetMessage,
    startFresh: (wired, threadID) => attachment.getPorts().startFresh(wired, threadID),
    service: AGENT_SERVICE,
    runsOn: running,
    [serviceUseMark]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, interrupt: running.interrupt },
  };
}
