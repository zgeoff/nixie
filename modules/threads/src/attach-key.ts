import type { InstalledUse, JsonValue, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { DeliveryRequest } from './messages/write-delivery.ts';
import type { Firing, HeardFiring, NewWait, SetWait, Wait, WaitView } from './triggers/types.ts';
import type {
  Delivered,
  MessageTypes,
  NewRun,
  NewThread,
  NewWakeRule,
  News,
  OwnThreads,
  SetWakeRule,
  ThreadReach,
  ThreadState,
  ThreadView,
} from './types.ts';
import type { PickedWake } from './wakes/pick-wakes.ts';
import type { LiveRule } from './wakes/read-live-rules.ts';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.threads.attach');

// Who opened a thread, and the kind whose operations bound it.
export interface ThreadOwner {
  readonly feature: string;
  readonly kind: string;
}

// What a source of news does with its own rules.
export interface RulePorts {
  readonly set: (
    wired: WiredTx,
    source: string,
    rule: NewWakeRule<JsonValue>,
  ) => Promise<SetWakeRule>;
  readonly cancel: (wired: WiredTx, source: string, ruleID: string) => Promise<boolean>;
  readonly readRules: (wired: WiredRead, source: string) => Promise<readonly LiveRule[]>;
  readonly resolveWakes: (
    wired: WiredTx,
    source: string,
    news: News<JsonValue>,
  ) => Promise<readonly PickedWake[]>;
}

export interface TriggerPorts {
  readonly fire: (wired: WiredTx, on: string, firing: Firing) => Promise<readonly HeardFiring[]>;
  readonly readWaits: (wired: WiredRead, feature: string) => Promise<readonly Wait[]>;
  readonly setWait: (wired: WiredTx, feature: string, wait: NewWait) => Promise<SetWait>;
  readonly checkWait: (
    wired: WiredRead,
    wait: NewWait,
  ) => Promise<Extract<SetWait, { readonly kind: 'refused' }> | null>;
  readonly stopWait: (wired: WiredTx, feature: string, key: string) => Promise<void>;
  readonly readWait: (wired: WiredRead, feature: string, key: string) => Promise<WaitView | null>;
}

export interface ThreadsPorts {
  readonly wakeRules: RulePorts;
  readonly triggers: TriggerPorts;
  readonly deliver: (wired: WiredTx, request: DeliveryRequest) => Promise<Delivered>;
  readonly readThread: (wired: WiredRead, threadID: string) => Promise<ThreadView | null>;
  readonly open: (wired: WiredTx, owner: ThreadOwner, thread: NewThread) => Promise<void>;
  readonly begin: (wired: WiredTx, feature: string, threadID: string, run: NewRun) => Promise<void>;
  readonly readRun: (wired: WiredRead, threadID: string) => Promise<SubjectRef | null>;
  readonly end: (wired: WiredTx, request: EndRequest) => Promise<void>;
  readonly readWaiting: (wired: WiredRead, threadID: string) => Promise<number>;
  readonly readAsking: (wired: WiredRead, threadID: string) => Promise<readonly string[]>;
  readonly readReach: (wired: WiredRead, threadID: string) => Promise<ThreadReach | null>;
  readonly interrupt: (wired: WiredTx, threadID: string) => Promise<void>;
  readonly readRecord: OwnThreads['readRecord'];
  readonly forgetMessage: OwnThreads['forgetMessage'];
}

export interface EndRequest {
  readonly feature: string;
  readonly threadID: string;
  readonly leave: ThreadState;
  readonly isStop: boolean;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly attach: (ports: ThreadsPorts) => () => void;
    readonly types: MessageTypes;
  };
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(
      `${installed.feature} lists a threads use that messages(), runner(), wakeRules(), triggers() or waits() did not build`,
    );
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
