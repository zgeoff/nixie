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
