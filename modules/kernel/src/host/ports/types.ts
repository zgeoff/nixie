import type { PortsHandle, portsKey } from '../../feature-kit/ports-key.ts';
import type { ActionID, QuestionID, Status, WaitingQuestion, WiredReadPort } from '../../types.ts';

export interface AskedAction {
  readonly actionID: ActionID;
  readonly operation: string;
  readonly input: unknown;
}

export interface KernelReads {
  // Every open question, oldest first.
  readonly readWaitingQuestions: WiredReadPort<[], readonly WaitingQuestion[]>;

  // The action behind a question, with its input. null for an unknown question, and for an action
  // whose input was forgotten or can't be read, or whose operation has gone.
  readonly readAskedAction: WiredReadPort<[questionID: QuestionID], AskedAction | null>;

  // What kernel.status returns.
  readonly readStatus: () => Promise<Status>;
}

// Each one throws while no running host holds it.
export interface KernelPorts extends KernelReads {
  readonly [portsKey]: PortsHandle;
}
