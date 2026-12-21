import type { JsonValue, WiredPort } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { OperationsFor } from '../runs/pick-allowed.ts';
import type { Delivered, Delivery, Fired, SetWait, ThreadsTables } from '../types.ts';
import type { KnownTriggers, Waiter } from './collect-triggers.ts';

export type WaitRow = Selectable<ThreadsTables['threads_waits']>;

export type Refused = Extract<SetWait, { readonly kind: 'refused' }>;

// One wait's hearing of a firing: the waiter names the thread, and the message goes to it.
export interface HearRequest {
  readonly waiter: Waiter;
  readonly fired: Fired;

  // The feature that offers the trigger, and its message type's stored name.
  readonly sender: string;
  readonly type: string;
  readonly delivery: Delivery<JsonValue>;
}

export type Heard =
  | { readonly kind: 'skipped' }
  | {
      readonly kind: 'delivered';
      readonly threadID: string;
      readonly delivered: Extract<Delivered, { readonly kind: 'accepted' }>;
    }
  | {
      readonly kind: 'refused';
      readonly threadID: string;
      readonly refused: Exclude<Delivered, { readonly kind: 'accepted' }>['kind'];
    };

export interface TriggerDeps {
  readonly operationsFor: OperationsFor;

  // Every trigger offered and every waiter, known once the service starts.
  readonly getKnown: () => KnownTriggers;

  // Runs the waiter's onFired and the delivery in a savepoint of their own, which a refused
  // delivery rolls back.
  readonly hear: WiredPort<[request: HearRequest], Heard>;
}
