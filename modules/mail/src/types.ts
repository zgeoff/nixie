import type {
  ActionID,
  ActionOrigin,
  Clock,
  FeatureNetwork,
  JsonValue,
  SealedSecret,
  WiredPort,
  WiredRead,
  WiredReadPort,
} from '@heynixie/kernel';
import type { PageReader } from '@heynixie/page-text';
import type { SecretHandle } from '@heynixie/secrets';

export interface MailOptions {
  readonly host: MailHost;
  readonly clock: Clock;

  // Your own actor, the only one that may list sent mail.
  readonly userID: string;

  // Null when nixie has no sandbox to read HTML in. A mail then shows its plain text.
  readonly reader: PageReader | null;

  // Puts a link ID in place of each link of a text. Null when nothing opens a link by its ID, and each
  // link then shows its address.
  readonly tagLinks: TagLinks | null;

  // Whether an address is one of yours, for a wait on @owner.
  readonly isYours: WiredReadPort<[place: MailPlace], object | null>;
  readonly pollEveryMs: number;

  // The least time between two wakes by replies to one mail.
  readonly replyWindowMs: number;

  // How long an answer to a mail wakes whoever sent it, when they name no time.
  readonly replyWakeMs: number;

  // How long after your yes, or after the request when no card was needed, a mail may still go.
  readonly sendWithinMs: number;
}

export interface MailPlace {
  readonly kind: string;
  readonly id: string;
}

// A text with the marks of its links, and the target of each by its index.
export interface LinkedText {
  readonly text: string;
  readonly links: readonly string[];
}

// Null when the action comes from no conversation, whose links nobody could open.
export type TagLinks = WiredPort<
  [action: Pick<ActionOrigin, 'cause'>, read: LinkedText],
  string | null
>;

// The one way to the mail service, which an adapter for each service implements. A failure that the
// service explains is a SendRefusedError, which may say how long to stay away.
export interface MailHost {
  // The places it goes to, known ahead, such as https://api.mail.example.
  readonly origins: readonly string[];

  // The hosts that the service may name later, each a suffix such as .api.mail.example.
  readonly hostSuffixes: readonly string[];

  // The place from which readChanges tells what is new.
  readonly begin: (out: Outside) => Promise<HostCursor>;
  readonly readChanges: (out: Outside, cursor: HostCursor) => Promise<HostChanges>;

  // Throws SendRefusedError while nothing has gone, and any other error when nobody can tell. It never
  // submits a Message-ID twice.
  readonly send: (out: Outside, mail: OutgoingMail) => Promise<SentMail>;

  // The mail with this Message-ID that the service took, or null when it shows none.
  readonly readSent: (out: Outside, messageID: string) => Promise<SentMail | null>;
}

export interface Outside {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
  readonly secret: SealedSecret;

  // The mailbox's own address, which names the one that sends and whose mail is read.
  readonly address: string;
}

// The service's own words for a place, which only its adapter reads.
export type HostCursor = JsonValue;

export interface HostChanges {
  readonly cursor: HostCursor;

  // Oldest first.
  readonly mails: readonly HostMail[];

  // More waits, so the next read comes at once.
  readonly hasMore: boolean;
}

export interface HostMail {
  readonly hostID: string;

  // By the service's clock, which may count whole seconds.
  readonly receivedAtMs: number;
  readonly raw: Uint8Array;
}

export interface OutgoingMail {
  readonly raw: Uint8Array;

  // Without its angle brackets.
  readonly messageID: string;

  // An earlier attempt may have left a draft, or sent it.
  readonly isRepeat: boolean;
}

export interface SentMail {
  readonly hostID: string;
}

export type MailTokens = Pick<SecretHandle, 'put' | 'remove' | 'seal' | 'list'>;

// The words of a raw mail.
export interface ParsedMail {
  readonly messageID: string | null;

  // The IDs it answers, nearest first.
  readonly references: readonly string[];

  // Empty when the mail names no sender.
  readonly from: string;
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly isCut: boolean;
  readonly attachments: readonly ParsedAttachment[];
}

export interface ParsedAttachment {
  readonly name: string;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

// State.

interface MailboxesTable {
  mailbox_id: string;

  // The event that holds the address.
  event_id: string;
  secret_ref: string;

  // The action that last connected it, which stands in for your answer when the poll goes out.
  connected_by: string;

  // The seq of the event that first connected it.
  since_seq: number;

  // No mail from before this is read.
  starts_at_ms: number;
  connected_at_ms: number;
  is_connected: number;

  // The place of the poll as JSON, or null before its first round.
  cursor: string | null;

  // The places that the service named itself, as a JSON list.
  found_origins: string;
}

// queued: it waits to go, or is on its way. unsure: nobody can tell whether it went.
export type MailState = 'received' | 'queued' | 'sent' | 'failed' | 'unsure';

interface MailsTable {
  mail_id: string;
  thread_id: string;
  mailbox_id: string;
  seq: number;
  at_ms: number;
  state: MailState;

  // The service's ID, or null until it took the mail.
  host_id: string | null;

  // A keyed digest of the Message-ID, or null for a mail with none.
  message_digest: string | null;
  is_unread: number;

  // The event that holds the words, or null once they are forgotten.
  event_id: string | null;
}

export interface MailTables {
  mail_mailboxes: MailboxesTable;
  mail_mails: MailsTable;
}

export type MailRow = Readonly<MailsTable>;

export interface MailScope {
  readonly name: 'mail';
  readonly tables: MailTables;
  readonly subjects: 'mail.mail' | 'mail.thread' | 'mail.mailbox';
}

// The mailbox that is connected now.
export interface ConnectedMailbox {
  readonly mailboxID: string;
  readonly address: string;
  readonly secretRef: string;
  readonly connectedBy: ActionID;
  readonly sinceSeq: number;
  readonly startsAtMs: number;
  readonly connectedAtMs: number;
  readonly cursor: HostCursor | null;
  readonly foundOrigins: readonly string[];
}

// Whether a list that you keep holds a place, and since when by the log's order. This is the shape that
// rules asks of a list, which no feature may import.
export type AddressKeeper = (
  wired: WiredRead,
  place: MailPlace,
) => Promise<{ readonly sinceSeq: number } | null>;
