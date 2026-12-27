import type {
  ActionResult,
  AnyScope,
  FeatureNetwork,
  Scope,
  SubjectRef,
  UntypedCapability,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { Heard, Said } from '../messages/types.ts';
import type { Message } from '../types.ts';
import type { ReservedReply } from './reserve-reply.ts';

export interface Step<S extends Scope = AnyScope> {
  // run: the run the step works for, or null for a thread between runs or one that never has them.
  readonly thread: {
    readonly id: string;
    readonly run: SubjectRef | null;
    readonly openedAtMs: number;
  };

  // What the thread may do, for a runner that offers it to a model. Act through act, below, so a
  // crash repeats nothing. It leaves out each operation whose result nixie keeps no copy of, since a
  // repeat could not give it back.
  readonly capability: Pick<
    UntypedCapability,
    'actor' | 'listOffered' | 'findListing' | 'onlyUses' | 'cause'
  >;

  // The messages no step has taken yet, oldest first. Ask again during a long step.
  readonly unread: () => Promise<readonly Message[]>;

  // What the thread heard and said before, oldest first, from after a message. Its own words are
  // from the thread itself.
  readonly readPast: (afterMessageID: string | null, limit: number) => Promise<readonly Message[]>;

  // Acts as the thread. One key acts once with one operation, however often the step runs: after a
  // crash it returns what the first action became. Once the run has acted as often as its maxActions
  // allows, it answers over-limit, and nothing is written or asked.
  readonly act: (
    key: string,
    operation: string,
    input: unknown,
    options?: StepActOptions,
  ) => Promise<ActionResult | OverLimit>;

  // What an earlier action under the key became, or null when none began. It never acts.
  readonly findAction: (key: string, operation: string) => Promise<ActionResult | null>;

  // Whether an action that was asked for at this place in the log may have gone out already, with
  // nothing here to show it: nixie was restored since, no action began under the key, and the operation
  // may reach outside. Never act under the key then, because that could send the same thing twice.
  readonly mayHaveActed: (key: string, operation: string, askedSeq: number) => Promise<boolean>;

  // One transaction, as the runner's feature. It throws StepOverError and writes nothing once the
  // step has returned, the thread has finished or a new run has begun since the step began, its
  // cause was stopped, or the host is stopping.
  readonly commit: <T>(work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // The commit's own transaction again, from inside a port that the commit's work called. A runner
  // that keeps records of its own, such as a model's transcript, comes back to the feature this way.
  readonly within: <T>(wired: WiredTx, work: (tx: StepTx<S>) => Promise<T>) => Promise<T>;

  // Reaches the places that the runner's reaches name and the rules allow, for work with no action,
  // such as a socket. It closes with the step. A change outside is an action.
  readonly network: FeatureNetwork;

  // The step returned, the thread finished, or the host stopped, so nothing this step does will be
  // kept.
  readonly stopped: AbortSignal;

  // The user wants this turn over, and the run goes on: end the turn and return. A step hears one
  // interrupt, so leave each message that came since for the next step, which hears its own. It also
  // aborts once the step returns, so a runner that kept the step hears it.
  readonly interrupted: AbortSignal;

  // Aborts at the first forget after this place in the log, at once when one has already come. It
  // tells that something went, not what. Take the place from readLastForgetSeq, in the read that
  // gave the words.
  readonly forgotten: (sinceSeq: number) => AbortSignal;
}

interface StepActOptions extends Pick<
  NonNullable<Parameters<UntypedCapability['actByName']>[2]>,
  'onStarted'
> {
  // Calls the action off, such as for an interrupt. One that has done nothing yet does nothing, and
  // one whose work may have reached outside ends as failed. What it committed or sent stands.
  readonly signal?: AbortSignal;
}

// The run may do no more of the operation. max is its limit.
export interface OverLimit {
  readonly kind: 'over-limit';
  readonly operation: string;
  readonly max: number;
}

// When a step asks to look again. isTurnOpen: the time belongs to a turn that isn't finished, such as
// a retry, where an idle wake has a time of its own.
export interface StepEnd {
  readonly nextAtMs: number;
  readonly isTurnOpen?: boolean;

  // The open turn takes no more messages, so what is unread starts no step before nextAtMs. It wakes the
  // thread once the turn has ended. Only an open turn can be full.
  readonly isTurnFull?: true;
}

export type StepTx<S extends Scope> = WriteTx<S> & {
  // Marks messages as read, with everything else this transaction keeps.
  readonly take: (messages: readonly Message[]) => Promise<void>;

  readonly reserveReply: () => Promise<ReservedReply>;

  // Keeps what the thread says in its record, beside the messages it was sent, and returns the
  // message's ID. The record outlives whatever else the runner keeps of its work.
  readonly say: (said: Said, reservation?: ReservedReply) => Promise<string>;

  // Keeps words that the runner heard the user say, such as on a call, and returns the message's ID.
  // They count as read, so they wake nothing.
  readonly hear: (heard: Heard) => Promise<string>;
};
