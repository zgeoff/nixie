import type { ActionOrigin, InstalledUse, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { DeliveredQuery } from '../messages/read-delivered.ts';
import type { DeliveryRequest } from '../messages/write-delivery.ts';
import type { RecordRead } from '../record/read-record-messages.ts';
import type { ForgottenMessage, RecordedMessage } from '../record/types.ts';
import type { MessageForgetting } from '../record/write-message-forgotten.ts';
import type { InterruptOptions } from '../runs/write-interrupted.ts';
import type { Beginning } from '../runs/write-run-began.ts';
import type { Finishing } from '../thread/write-thread-finished.ts';
import type { Opening } from '../thread/write-thread-opened.ts';
import type { StopQuery } from '../triggers/read-may-stop.ts';
import type { FiringRequest } from '../triggers/write-firing.ts';
import type {
  AllowedThread,
  AskerWait,
  Delivered,
  DeliveredState,
  FireResult,
  MessageTypes,
  NewWait,
  SetWait,
  SetWaitForAsker,
  ThreadView,
  WaitView,
  When,
} from '../types.ts';

type Refused = Extract<SetWait, { readonly kind: 'refused' }>;

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.threads.attach');

export interface ThreadsPorts {
  readonly deliver: (wired: WiredTx, request: DeliveryRequest) => Promise<Delivered>;
  readonly readThread: (wired: WiredRead, threadID: string) => Promise<ThreadView | null>;
  readonly readDelivered: (
    wired: WiredRead,
    query: DeliveredQuery,
  ) => Promise<ReadonlyMap<string, DeliveredState>>;
  readonly readThreadsThatMay: (
    wired: WiredRead,
    operations: readonly string[],
  ) => Promise<readonly string[]>;
  readonly open: (wired: WiredTx, opening: Opening) => Promise<void>;
  readonly begin: (wired: WiredTx, beginning: Beginning) => Promise<void>;
  readonly finish: (wired: WiredTx, finishing: Finishing) => Promise<SubjectRef | null>;

  // Returns the run that ended, which the runner's feature stops in the same transaction.
  readonly stop: (wired: WiredTx, finishing: Finishing) => Promise<SubjectRef | null>;

  // Returns false, and changes nothing, for a thread that the feature didn't open.
  readonly interrupt: (
    wired: WiredTx,
    feature: string,
    threadID: string,
    options?: InterruptOptions,
  ) => Promise<boolean>;
  readonly lookAgain: (wired: WiredTx, threadID: string) => Promise<boolean>;
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;
  readonly readAllowed: (wired: WiredRead, threadID: string) => Promise<AllowedThread | null>;

  // Refuses a thread that the feature didn't open.
  readonly readRecord: (
    wired: WiredRead,
    feature: string,
    read: RecordRead,
  ) => Promise<readonly RecordedMessage[]>;
  readonly forgetMessage: (
    wired: WiredTx,
    forgetting: MessageForgetting,
  ) => Promise<ForgottenMessage>;
  readonly fire: (wired: WiredTx, firing: FiringRequest) => Promise<FireResult>;
  readonly readMayStop: (wired: WiredRead, query: StopQuery) => Promise<boolean>;

  // Each takes the waiter's feature, which the service knows from the use.
  readonly setWait: (wired: WiredTx, feature: string, wait: NewWait) => Promise<SetWait>;
  readonly checkWait: (wired: WiredRead, feature: string, wait: NewWait) => Promise<Refused | null>;
  readonly pickExpiresAtMs: (when: When) => number | null;
  readonly describeWhen: (wired: WiredRead, when: When) => Promise<string | null>;
  readonly stopWait: (wired: WiredTx, feature: string, key: string) => Promise<void>;

  // Each refuses a thread that the feature didn't open.
  readonly readWaitCount: (wired: WiredRead, feature: string, threadID: string) => Promise<number>;
  readonly stopEndlessWaits: (wired: WiredTx, feature: string, threadID: string) => Promise<number>;

  // Each takes the feature that offers the trigger, which the service knows from the use.
  readonly setAskerWait: (
    wired: WiredTx,
    feature: string,
    action: Pick<ActionOrigin, 'cause' | 'onlyUses'>,
    wait: AskerWait,
  ) => Promise<SetWaitForAsker>;
  readonly endAskerWait: (
    wired: WiredTx,
    feature: string,
    key: string,
    untilMs: number,
  ) => Promise<void>;
  readonly stopAskerWait: (wired: WiredTx, feature: string, key: string) => Promise<void>;
  readonly readWait: (wired: WiredRead, feature: string, key: string) => Promise<WaitView | null>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly attach: (ports: ThreadsPorts) => () => void;
    readonly types: MessageTypes;
  };
}

export function pickAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(
      `${installed.feature} lists a threads use that no builder of threads made: use threads.messages.use(), threads.runners.use(), threads.triggers.offer() or threads.triggers.use()`,
    );
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
