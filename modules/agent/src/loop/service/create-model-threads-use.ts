import { useKey } from '@heynixie/kernel';
import type {
  Scope,
  ServiceUse,
  SubjectRef,
  UseBinding,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import type { Leave, OwnThreads } from '@heynixie/threads';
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
    ...(options.onWoken === undefined ? {} : { onWoken: options.onWoken }),
    ...(options.runsWhileHeld === undefined ? {} : { runsWhileHeld: options.runsWhileHeld }),
    runStep: (step) =>
      attachment.getPorts().runTurns(step, {
        options,
        binding: attachment.getBinding(),
        lookAgain: running.lookAgain,
      }),
  });

  const probeStepping = async (wired: WiredRead, threadID: string): Promise<boolean> => {
    const isInStep = await running.isStepping(wired, threadID);
    const isAsking = await attachment.getPorts().probeAsking(wired, threadID);

    return isInStep || isAsking;
  };

  const closeEnded = async (
    wired: WiredTx,
    threadID: string,
    run: SubjectRef | null,
    after: Leave,
  ) => {
    if (after.leave === 'ended') {
      const feature = attachment.getBinding().feature;

      await attachment.getPorts().closeEnded(wired, { feature, threadID, run });
    }
  };

  return {
    open: running.open,
    begin: running.begin,
    finish: async (wired, threadID, after) => {
      const run = await running.finish(wired, threadID, after);

      await closeEnded(wired, threadID, run, after);

      return run;
    },
    stop: async (wired, threadID, after) => {
      const run = await running.stop(wired, threadID, after);

      await closeEnded(wired, threadID, run, after);

      return run;
    },
    interrupt: running.interrupt,
    lookAgain: running.lookAgain,
    readWaiting: running.readWaiting,
    isStepping: probeStepping,
    countWaits: running.countWaits,
    readAllowed: running.readAllowed,
    readRecord: running.readRecord,
    forgetMessage: running.forgetMessage,
    eraseTranscript: (wired, threadID) =>
      attachment.getPorts().eraseTranscript(wired, attachment.getBinding().feature, threadID),
    startFresh: (wired, threadID) => attachment.getPorts().startFresh(wired, threadID),
    readTurnState: (wired, threadID) => attachment.getPorts().readTurnState(wired, threadID),
    service: AGENT_SERVICE,
    runsOn: running,
    [useKey]: { bind: attachment.bind },
    [attachKey]: { attach: attachment.attach, interrupt: running.interrupt },
  };
}
