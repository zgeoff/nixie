import type { SubjectRef } from '../../core-tier/types.ts';
import type { PortsHandle, portsKey } from '../../feature-kit/ports-key.ts';
import type { GrantCapability } from '../../service/types.ts';
import type {
  ActionID,
  Actor,
  QuestionID,
  Status,
  WaitingQuestion,
  WiredPort,
  WiredReadPort,
} from '../../types.ts';

export interface AskedAction {
  readonly actionID: ActionID;
  readonly operation: string;
  readonly input: unknown;
}

// Which action to read: this one, or the one behind this question.
export type AskedFrom = { readonly actionID: ActionID } | { readonly questionID: QuestionID };

export interface ActionWork {
  readonly cause: readonly SubjectRef[];

  // Nothing of it runs any more: no card, no prepare and no send of it is open.
  readonly isEnded: boolean;
}

export interface KernelReads {
  // Open questions, oldest first. Filter by the stop and subject change that would withdraw them.
  readonly readWaitingQuestions: WiredReadPort<
    [withdrawnBy?: { readonly stop: SubjectRef; readonly change: SubjectRef }, viewerID?: string],
    readonly WaitingQuestion[]
  >;

  // An action, or the one behind a question, with its input. null for an unknown one, and for an
  // action whose input was forgotten or can't be read, or whose operation has gone.
  readonly readAskedAction: WiredReadPort<[from: AskedFrom], AskedAction | null>;

  // For a service that holds something for one action until it ends. null for an unknown action.
  readonly readActionWork: WiredReadPort<[actionID: ActionID], ActionWork | null>;

  // What kernel.status returns.
  readonly readStatus: () => Promise<Status>;
}

export interface KernelBindings extends KernelReads {
  readonly capability: GrantCapability;
  readonly createActor: WiredPort<[label: string], Actor>;
  readonly retireActor: WiredPort<[id: string], 'retired' | 'missing'>;
}

export interface KernelPorts extends KernelBindings {
  readonly [portsKey]: PortsHandle;
}
