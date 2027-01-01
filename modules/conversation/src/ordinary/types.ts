import type { ActionOrigin, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type {
  FileRefusal,
  OrdinaryRecordLookup,
  SendingAction,
  StoppedTrigger,
} from '@heynixie/threads';
import type { z } from 'zod';
import type { schemas } from './schemas.ts';

export type OrdinaryAuthor = z.infer<typeof schemas.authorSchema>;

export type ReplyAuthor = z.infer<typeof schemas.replyAuthor>;

export type OrdinaryWords = z.infer<typeof schemas.messageWords>;

export type MessageAbout = NonNullable<z.infer<typeof schemas.storedMetadata>['about']>;

export type OrdinaryReceipt = z.infer<typeof schemas.receiptSchema>;

export type RecordPlaceQuery = Parameters<OrdinaryRecordLookup['readPlaces']>[1];

export interface HeldLegacyStart {
  readonly waitID: string;
  readonly reason: string;
}

export interface Participant {
  readonly membershipID: string;
  readonly threadID: string;
  readonly inboxID: string;
  readonly agentID: string;
  readonly model: string | null;
}

export interface ThreadAudience {
  readonly membershipVersion: number;
  readonly participants: readonly Participant[];
}

export interface OrdinaryAgent {
  readonly agentID: string;
}

export interface OrdinaryMessage {
  readonly visibility?: 'transcript';
  readonly threadID: string;
  readonly messageID: string;
  readonly author: OrdinaryAuthor;
  readonly originThreadID: string | null;
  readonly scheduleID: string | null;
  readonly replyTo: string | null;
  readonly recipientMembershipIDs: readonly string[];
  readonly atMs: number;
  readonly seq: number;
  readonly words: OrdinaryWords | null;
  readonly turnID: string | null;
  readonly sourceMessageID: string | null;
  readonly replyAuthor?: ReplyAuthor | null;
  readonly about?: MessageAbout;
  readonly sourceInboxID?: string | null;
  readonly sourceActionID?: string | null;
  readonly state?: 'fresh-start';
}

export interface OrdinaryDelivery {
  readonly message: OrdinaryMessage & { readonly words: OrdinaryWords };
  readonly reference?: SubjectRef;
  readonly recipients: readonly Participant[];
  readonly action: SendingAction | null;
  readonly sourceInboxID: string | null;
  readonly dueAtMs?: number;
  readonly resetsWakeCount: boolean;
  readonly wake?: false;

  // The only recipients that the delivery wakes. Left out, it wakes each recipient.
  readonly wakeInboxIDs?: readonly string[];

  // When the wake falls, for one held until then.
  readonly wakeAtMs?: number;
}

export type OrdinaryDelivered =
  | FileRefusal
  | {
      readonly kind: 'accepted';
      readonly wokenInboxIDs: readonly string[];
      readonly wakeLimitReached: boolean;
    };

export type DeliverOrdinary = (
  wired: WiredTx,
  delivery: OrdinaryDelivery,
) => Promise<OrdinaryDelivered>;

interface AgentChoice {
  readonly agentID?: string;
  readonly model?: string;
}

export interface OrdinaryOptions {
  readonly userID: string;
  readonly originalAgentID: string | ((wired: WiredRead) => Promise<string | null>);
  readonly agentSubjectType?: `${string}.${string}`;

  // Used for actions outside an ordinary inbox, and for the current authority of a bound inbox.
  readonly readAgentID: (wired: WiredRead, actorID: string) => Promise<string | null>;
  readonly readAgentName: (wired: WiredRead, agentID: string) => Promise<string | null>;
  readonly resolveAgent: (
    wired: WiredRead,
    choice: AgentChoice,
    action?: ActionOrigin,
  ) => Promise<OrdinaryAgent | null>;
  readonly giveWithoutRecipients: (
    wired: WiredTx,
    delivery: OrdinaryDelivery,
  ) => Promise<FileRefusal | null>;

  // Ends the triggers that wake the participant alone, and returns them.
  readonly stopMembershipTriggers: (
    wired: WiredTx,
    participant: Participant,
  ) => Promise<readonly StoppedTrigger[]>;

  // The triggers that stopMembershipTriggers would end now.
  readonly readMembershipTriggers: (
    wired: WiredRead,
    participant: Participant,
  ) => Promise<readonly StoppedTrigger[]>;
  readonly scrubText: (text: string) => string;
  readonly readImportedWords?: ReadImportedWords;
  readonly slots?: number;
  readonly userSlots?: number;
}

export type ReadImportedWords = (
  wired: WiredRead,
  eventIDs: readonly string[],
) => Promise<
  ReadonlyMap<
    string,
    | (OrdinaryWords & {
        readonly title?: string;
        readonly brief?: string;
      })
    | null
  >
>;

export interface OrdinaryTables {
  conversation_history_imports: {
    thread_id: string;
    membership_id: string;
    source_key: string;
    title_event_id: string;
  };
  conversation_threads: {
    thread_id: string;
    membership_version: number;
    opening_id: string | null;
    title_event_id: string | null;
    changed_seq: number;
    heartbeat_minutes: number | null;
  };
  conversation_participants: {
    membership_id: string;
    thread_id: string;
    inbox_id: string;
    agent_id: string;
    model: string | null;
    left_seq: number | null;
  };
  conversation_shares: {
    membership_id: string;
    message_id: string;
  };
  conversation_messages: {
    message_id: string;
    event_id: string;
    thread_id: string;
    seq: number;
    at_ms: number;
    is_user_only: number;
    source_message_id: string | null;
    metadata: string;
    receipt_key: string;
    wakes: number | null;
    wake_limit_reached: number | null;
  };
}

export interface OrdinaryReply {
  readonly inboxID: string;
  readonly key: string;
  readonly text: string;
  readonly sourceMessageID: string;
  readonly model: string;
  readonly audienceMembershipIDs: readonly string[];
}
