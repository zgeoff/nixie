import type { FeatureNetwork, JsonValue, SealedSecret } from '@heynixie/kernel';
import type { z } from 'zod';

// The network and the token of the work that asks. The network adds the token on the way out.
export interface Outside {
  readonly network: Pick<FeatureNetwork, 'fetch'>;
  readonly signal: AbortSignal;
  readonly secret: SealedSecret;

  // The address of the mailbox, which names the identity that sends.
  readonly address: string;
}

export interface FastmailOptions {
  readonly nowMs: () => number;

  // Such as https://api.fastmail.com/jmap/session, which is used when left out.
  readonly sessionURL?: string;

  // The real limits when left out.
  readonly limits?: ReadLimits;
}

export interface ReadLimits {
  // The most raw mail that one read holds.
  readonly batchBytes: number;

  // A larger mail arrives with its sender and subject alone.
  readonly readableBytes: number;
}

export interface HostMail {
  readonly hostID: string;
  readonly receivedAtMs: number;
  readonly raw: Uint8Array;
}

export interface HostChanges {
  readonly cursor: JsonValue;
  readonly mails: readonly HostMail[];
  readonly hasMore: boolean;
}

export interface OutgoingMail {
  readonly raw: Uint8Array;
  readonly messageID: string;
  readonly isRepeat: boolean;
}

// The calls on one account that a token opened.
export interface JMAPAccount {
  // Runs one method and returns its arguments. It throws a JMAPError for one that did nothing, and any
  // other error when nobody can tell.
  readonly call: <Schema extends z.ZodType>(
    method: string,
    args: Record<string, unknown>,
    schema: Schema,
  ) => Promise<z.output<Schema>>;
  readonly readBlob: (blobID: string) => Promise<Uint8Array>;
  readonly writeBlob: (raw: Uint8Array) => Promise<string>;
}
