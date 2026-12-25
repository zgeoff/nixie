import type { AgentModel, ModelChoice } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ReadModel } from '@heynixie/models';
import invariant from 'tiny-invariant';
import { TASKS_FEATURE } from '../start/constants.ts';

interface AskedTaskModel {
  readonly taskModel: string;
  readonly inTurn?: ModelChoice | undefined;
}

export interface TaskModelNeeds<Profile> {
  // The name of the model that a thread's task asked for, or null for the usual one.
  readonly readTaskModel: (wired: WiredRead, threadID: string) => Promise<string | null>;

  // Whether the open run of a thread has a dollar limit.
  readonly needsPrice: (wired: WiredRead, threadID: string) => Promise<boolean>;
  readonly readModel: (
    wired: WiredRead,
    asked: AskedTaskModel,
  ) => Promise<ReadModel<Profile> | null>;
}

// Reads the model of each thread as readUsual does, but the one that a task asked for by name where
// its thread's task did. The turn of a task waits while that one is gone.
export function makeTaskModelReader<Profile>(
  readUsual: AgentModel<Profile>['readModel'],
  needs: TaskModelNeeds<Profile>,
): AgentModel<Profile>['readModel'] {
  return async (wired, asked) => {
    const usual = await readUsual(wired, asked);

    if (asked.feature !== TASKS_FEATURE || usual.kind === 'sandbox-host') {
      return usual;
    }

    const taskModel = await needs.readTaskModel(wired, asked.threadID);

    if (taskModel === null) {
      return usual;
    }

    const read = await needs.readModel(wired, { taskModel, inTurn: asked.inTurn });

    invariant(read !== null, 'only small requests can have no model');

    if (read.kind === 'waiting') {
      return { kind: 'model', provider: read.provider, text: read.text };
    }

    const needsPrice = await needs.needsPrice(wired, asked.threadID);

    return needsPrice && !read.isPriced
      ? {
          kind: 'model',
          provider: read.provider,
          text: `The task has a dollar limit, and nixie doesn't know what the model ${taskModel} costs. Give the task a model with a known price, or no dollar limit, to let it go on.`,
        }
      : read;
  };
}
