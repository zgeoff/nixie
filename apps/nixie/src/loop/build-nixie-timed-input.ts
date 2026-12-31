import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { OrdinaryOptions, createOrdinaryThreads } from '@heynixie/conversation';
import type { TriggerTargets } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { buildNixieTriggerTargets } from './build-nixie-trigger-targets.ts';
import type { TriggerNeeds } from './build-nixie-trigger-targets.ts';

interface TimedInputPorts {
  readonly triggerTargets: TriggerTargets;
}

export function buildNixieTimedInput(
  options: Pick<OrdinaryOptions, 'userID'>,
  findOrdinary: () => ReturnType<typeof createOrdinaryThreads> | undefined,
  needs: TriggerNeeds,
): TimedInputPorts {
  const readOrdinary = () => {
    const ordinary = findOrdinary();

    invariant(ordinary !== undefined, 'timed delivery requires ordinary conversation');

    return ordinary;
  };

  return {
    triggerTargets: buildNixieTriggerTargets(
      options.userID,
      readOrdinary,
      needs,
      CONVERSATION_THREAD_ID,
    ),
  };
}
