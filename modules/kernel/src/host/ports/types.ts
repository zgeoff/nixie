import type { SubjectRef } from '../../core-tier/types.ts';
import type { PortsHandle, portsKey } from '../../feature-kit/ports-key.ts';
import type { ActionID, QuestionID, Status, WaitingQuestion, WiredReadPort } from '../../types.ts';

export interface AskedAction {
  readonly actionID: ActionID;
  readonly operation: string;
  readonly input: unknown;
}

export interface ActionWork {
  readonly cause: readonly SubjectRef[];

  // Nothing of it runs any more: no card, no prepare and no send of it is open.
  readonly isEnded: boolean;
}

export interface KernelReads {
  // Every open question, oldest first.
  readonly readWaitingQuestions: WiredReadPort<[], readonly WaitingQuestion[]>;

  // The action behind a question, with its input. null for an unknown question, and for an action
  // whose input was forgotten or can't be read, or whose operation has gone.
  readonly readAskedAction: WiredReadPort<[questionID: QuestionID], AskedAction | null>;

  // For a service that holds something for one action until it ends. null for an unknown action.
  readonly readActionWork: WiredReadPort<[actionID: ActionID], ActionWork | null>;

  // What kernel.status returns.
  readonly readStatus: () => Promise<Status>;
}

// Each one throws while no running host holds it.
export interface KernelPorts extends KernelReads {
  readonly [portsKey]: PortsHandle;
}
