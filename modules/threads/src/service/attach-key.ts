import type { InstalledUse, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { DeliveryRequest } from '../messages/write-delivery.ts';
import type { Beginning } from '../runs/write-run-began.ts';
import type { Finishing } from '../thread/write-thread-finished.ts';
import type { Allowed, Delivered, MessageTypes, NewThread, ThreadView } from '../types.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.threads.attach');

export interface ThreadsPorts {
  readonly deliver: (wired: WiredTx, request: DeliveryRequest) => Promise<Delivered>;
  readonly readThread: (wired: WiredRead, threadID: string) => Promise<ThreadView | null>;
  readonly open: (wired: WiredTx, feature: string, thread: NewThread) => Promise<void>;
  readonly begin: (wired: WiredTx, beginning: Beginning) => Promise<void>;
  readonly finish: (wired: WiredTx, finishing: Finishing) => Promise<void>;

  // Returns the run that ended, which the runner's feature stops in the same transaction.
  readonly stop: (wired: WiredTx, finishing: Finishing) => Promise<SubjectRef | null>;
  readonly interrupt: (wired: WiredTx, feature: string, threadID: string) => Promise<void>;
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;
  readonly readAllowed: (wired: WiredRead, threadID: string) => Promise<Allowed | null>;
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
      `${installed.feature} lists a threads use that threads.messages.use() or threads.runners.use() did not build`,
    );
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
