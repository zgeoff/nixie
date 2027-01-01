import type { ActionOrigin, InstalledUse, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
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
import type { AskerWait, Delivered, MessageTypes, SetWaitForAsker, ThreadView } from '../types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.threads.attach');

export interface ThreadsPorts {
  readonly deliver: (wired: WiredTx, request: DeliveryRequest) => Promise<Delivered>;
  readonly readThread: (wired: WiredRead, threadID: string) => Promise<ThreadView | null>;
  readonly readThreadsThatMay: (
    wired: WiredRead,
    operations: readonly string[],
  ) => Promise<readonly string[]>;
  readonly open: (wired: WiredTx, opening: Opening) => Promise<void>;
  readonly begin: (wired: WiredTx, beginning: Beginning) => Promise<void>;

  // Returns the run that ended.
  readonly finish: (wired: WiredTx, finishing: Finishing) => Promise<SubjectRef | null>;

  // Returns false, and changes nothing, for a thread that the feature didn't open.
  readonly interrupt: (
    wired: WiredTx,
    feature: string,
    threadID: string,
    options?: InterruptOptions,
  ) => Promise<boolean>;
  readonly lookAgain: (wired: WiredTx, threadID: string) => Promise<boolean>;
  readonly reschedule: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;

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
  readonly fire: (wired: WiredTx, firing: FiringRequest) => Promise<void>;
  readonly readMayStop: (wired: WiredRead, query: StopQuery) => Promise<boolean>;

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
      `${installed.feature} lists a threads use that no builder of threads made: use threads.messages.use(), threads.runners.use() or threads.triggers.offer()`,
    );
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
