// An attachment of a v1 mail. v1 kept the bytes of the first ones of a received mail, up to a limit.
interface V1MailAttachment {
  readonly name: string;
  readonly bytes: number;
  readonly isStored: boolean;
}

// A mail that v1 kept, with its words opened.
export interface V1Mail {
  readonly mailID: string;
  readonly shortID: string;
  readonly direction: 'in' | 'out';

  // The first kept mail of its thread, whose ID the thread takes, since v1 gave a thread a short ID alone.
  readonly threadID: string;
  readonly threadShortID: string;
  readonly startsThread: boolean;
  readonly hostID: string;
  readonly atMs: number;
  readonly isUnread: boolean;
  readonly from: string;
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly attachments: readonly V1MailAttachment[];

  // null when the mail has none
  readonly messageID: string | null;
  readonly references: readonly string[];

  // when v1 took it in, or sent it
  readonly keptAtMs: number;
  readonly sequence: number;

  // the key that seals its record and its attachments
  readonly keyID: string;

  // the v1 records that hold a copy of its words, its own among them
  readonly copies: readonly number[];
}

export interface V1MailSource {
  // oldest first
  readonly mails: readonly V1Mail[];

  // the mails whose words v1 no longer holds, by whether you forgot them
  readonly forgottenCount: number;
  readonly lostCount: number;
}

// The bytes of an attachment, and the file that holds them in nixie.
export interface MailFile {
  readonly fileID: string;
  readonly bytes: Uint8Array;
}
