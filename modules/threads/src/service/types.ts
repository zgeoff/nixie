import type {
  ActionOrigin,
  Feature,
  Outbox,
  Service,
  SubjectRef,
  UseLimit,
  WiredPort,
  WiredRead,
  WiredReadPort,
  WiredTx,
} from '@heynixie/kernel';
import type { THREADS_SERVICE } from '../constants.ts';
import type { readDeliveriesForUpgrade } from '../messages/read-deliveries-for-upgrade.ts';
import type { WakeLimit } from '../messages/write-delivery.ts';
import type { ReadRecordOperation } from '../record/build-read-record.ts';
import type { OrdinaryRecordLookup, ReadRecord, RecordedMessage } from '../record/types.ts';
import type { ReadRestoredOperation } from '../restores/build-read-restored.ts';
import type { ImportedInbox } from '../thread/write-imported-inbox.ts';
import type { ListWaitsOperation } from '../triggers/operations/build-list-waits.ts';
import type { StopWaitOperation } from '../triggers/operations/build-stop-wait.ts';
import type { WaitOperation } from '../triggers/operations/build-wait.ts';
import type { readWaitsForUpgrade } from '../triggers/read-waits-for-upgrade.ts';
import type { TriggerTargets, WaitDefaults, WordRecent } from '../triggers/types.ts';
import type { writeImportedWait } from '../triggers/write-imported-wait.ts';
import type { WaitHeir } from '../triggers/write-waits-handed-on.ts';
import type { AnyMessageType, GiveFiles, ThreadsScope, TriggerListing } from '../types.ts';

export interface ThreadsOptions {
  readonly prepare?: (wired: WiredTx) => Promise<void>;

  readonly actorID: string;
  readonly resolveWorker?: WiredReadPort<
    [inboxID: string, cause: readonly SubjectRef[]],
    ThreadWorker
  >;

  // The actor whose messages read as the user's. Every other actor is named for what it is.
  readonly userID: string;

  // The operations in a kind's column of the capabilities table.
  readonly operationsFor: (kind: string) => readonly string[];

  // Whether a row of the capabilities table names the kind.
  readonly isKindNamed: (kind: string) => boolean;

  // How many wakes in a row threads may give each other, or 0 for no limit, and the thread told once a
  // message passes it. A message past it arrives without a wake.
  readonly wakeLimit: WakeLimit;

  // How long nothing may offer a wait's trigger before the wait is marked broken and whoever hears it
  // is told. An hour by default, so a restart that leaves a feature out for a while tells nobody.
  readonly sourceGoneMs?: number;

  // The usual window of a wait that a thread sets, how far back a new wait looks for what it just
  // missed, and how much of that it gives. 15 minutes, 10 minutes and 20 when left out.
  readonly waits?: WaitDefaults;
  readonly triggerTargets?: TriggerTargets;

  // Words what a new wait of a thread just missed as its message would read on that thread. Left out,
  // the message's type words it.
  readonly wordRecent?: WordRecent;

  // Offers threads.read, which reads the record and searches it, and needs search.create() in the
  // plan. Left out, nothing reads the record but the user's own view.
  readonly isRecordSearchable?: true;

  readonly recordLookup?: OrdinaryRecordLookup;
  readonly recordedMessageTypes?: ReadonlyMap<string, AnyMessageType>;

  // Takes every known secret out of a text, for the reads that page or shorten one.
  readonly scrubText?: (text: string) => string;

  // Opens the files a message names to the thread that gets it. Left out, a text that names a file
  // is refused, and start refuses a feature's message type that marks one.
  readonly giveFiles?: GiveFiles;

  // The user's IANA zone while no message of theirs carries one. UTC when left out.
  readonly homeZone?: string;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- an interface has no index signature, so it fails the operation map
type ThreadsOperations = {
  readonly 'threads.read-restored': ReadRestoredOperation;
  readonly 'threads.wait': WaitOperation;
  readonly 'threads.list-waits': ListWaitsOperation;
  readonly 'threads.stop-wait': StopWaitOperation;
};

// With a searchable record. A table names threads.read only when the service offers it, so the
// service's type says which.
export type RecordOperations = ThreadsOperations & {
  readonly 'threads.read': ReadRecordOperation;
};

export interface ThreadsService<Ops extends ThreadsOperations = ThreadsOperations> extends Service<
  typeof THREADS_SERVICE,
  Feature<ThreadsScope, Ops>
> {
  readonly owner: Feature<ThreadsScope, Ops>;

  // Takes the kernel's late notices.
  readonly outbox: Outbox;
  readonly stopTriggersForInbox: WiredPort<[inboxID: string], void>;

  // Moves the inbox's waits for the heir's triggers to the heir, for an inbox whose agent goes.
  readonly handOnTriggers: WiredPort<[inboxID: string, heir: WaitHeir], void>;

  // What the thread may wait for now: the triggers of its kind's column that its run and its
  // starter were given, and that an installed feature offers. None for a thread nixie doesn't know.
  readonly readTriggers: (wired: WiredRead, threadID: string) => Promise<readonly TriggerListing[]>;

  // One page of any thread's record, as the user's own view shows it, for the distribution to hand to
  // a feature as a port. A thread nixie doesn't know has none.
  readonly readRecord: ReadRecord;
  readonly readRecordedMessage: WiredReadPort<[messageID: string], RecordedMessage | null>;

  readonly readCause: WiredReadPort<[threadID: string], readonly SubjectRef[]>;
  readonly importInbox: (wired: WiredTx, input: ImportedInbox) => Promise<void>;
  readonly importWait: (
    wired: WiredTx,
    input: Parameters<typeof writeImportedWait>[1],
  ) => Promise<void>;
  readonly readUpgradeWaits: WiredReadPort<
    [waitIDs: readonly string[]],
    Awaited<ReturnType<typeof readWaitsForUpgrade>>
  >;
  readonly readUpgradeDeliveries: WiredReadPort<
    [query: Parameters<typeof readDeliveriesForUpgrade>[1]],
    Awaited<ReturnType<typeof readDeliveriesForUpgrade>>
  >;

  // Whether the user typed the whole text in one part of one of their newest 50 messages on the
  // action's last thread. Words they pasted, or that a runner heard, never count.
  readonly wasTyped: (
    wired: WiredRead,
    action: Pick<ActionOrigin, 'cause'>,
    text: string,
  ) => Promise<boolean>;

  // Every open thread with a step running or a turn that has yet to end.
  readonly readWorkingThreadIDs: WiredReadPort<[], readonly string[]>;

  // The user's IANA zone now: that of their newest message on any thread that carries one the runtime
  // can format, or else homeZone. Hand it to whatever reads a local time.
  readonly readZone: (wired: WiredRead) => Promise<string>;

  // Whether readZone's answer comes from a message or from homeZone.
  readonly readZoneSource: (wired: WiredRead) => Promise<ZoneSource>;
}

export type ThreadWorker =
  | {
      readonly kind: 'active';
      readonly actorID: string;
      readonly subject: SubjectRef;
      readonly grant: SubjectRef | null;
      readonly membership?: SubjectRef;
      readonly operations?: readonly string[];
      readonly onlyUses?: readonly UseLimit[];
    }
  | { readonly kind: 'held'; readonly reason: 'missing-identity' | 'inconsistent-binding' }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'unmanaged' };

export type ZoneSource = 'message' | 'settings';
