import type { Log } from '@heynixie/log/records';
import type { Kysely, Transaction } from 'kysely';
import type { UnknownChoice } from '../types';

// An action of a tool whose attempt left a record before it asked the provider, as a settler reads it
export interface SettledAttempt {
  readonly actionID: string;
  readonly taskID: string;
  readonly tool: string;

  // the number of the attempt that ended with no result
  readonly attempt: number;
}

export interface AnswerSettle extends SettledAttempt {
  readonly choice: UnknownChoice;
}

// A feature's say about an attempt that ended with no result, for a tool that moves money. A tool
// that no settler names settles as the connector's reconcile says.
export interface ActionSettler {
  // Whether the attempt certainly never reached the provider, so a restart fails the action and
  // gives its charge back in place of asking the user
  readonly probeNotReached: (
    log: Log,
    db: Kysely<unknown>,
    attempt: SettledAttempt,
  ) => Promise<boolean>;

  // Whether the attempt may have reached the provider and the feature settles it with no question
  // to the user, as a purchase it records as unconfirmed
  readonly probeUnconfirmed: (
    log: Log,
    db: Kysely<unknown>,
    attempt: SettledAttempt,
  ) => Promise<boolean>;

  // Writes what the settled attempt leaves behind, in the transaction that settles the action
  readonly writeUnconfirmed: (
    tx: Transaction<unknown>,
    log: Log,
    attempt: SettledAttempt,
  ) => Promise<void>;

  // Whether a retry would send the action again when the attempt may already have reached the provider
  readonly probeRetryRefused: (
    log: Log,
    db: Kysely<unknown>,
    attempt: SettledAttempt,
  ) => Promise<boolean>;

  // Writes what the user's answer that the action happened, or that it was dropped, leaves behind,
  // in the transaction of the answer
  readonly writeAnswered: (
    tx: Transaction<unknown>,
    log: Log,
    answer: AnswerSettle,
  ) => Promise<void>;
}

const added = new Map<string, ActionSettler>();

// Each feature with a tool that moves money adds one settler, once it starts, and a feature that is
// off adds none. The server clears the list at its start.
export const actionSettlers = {
  add: (feature: string, settler: ActionSettler): void => {
    added.set(feature, settler);
  },

  // removes the feature's settler only while it is still the given one
  remove: (feature: string, settler: ActionSettler): void => {
    if (added.get(feature) === settler) {
      added.delete(feature);
    }
  },
  clear: (): void => {
    added.clear();
  },
  list: (): readonly ActionSettler[] => [...added.values()],
};
