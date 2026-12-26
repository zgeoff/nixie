import type { Files } from '@heynixie/files';
import type { Clock, JsonObject, JsonValue, Operation, Scope, WiredTx } from '@heynixie/kernel';
import type { z } from 'zod';
import type { callIntentSchema } from '../schema/call-intent-schema.ts';
import type { unavailableSchema } from '../schema/unavailable-schema.ts';
import type { ServerTrouble } from '../servers/find-trouble.ts';
import type { CallAsk, ConnectedServer, PickOffer, SignIns } from '../types.ts';
import type { ToolReply } from './build-reply.ts';

export interface ServerScope extends Scope {
  readonly tables: object;
  readonly subjects: never;
}

export interface ToolOutput {
  readonly text: string;
  readonly data?: JsonValue | undefined;
  readonly pictures: string[];
}

export type Unavailable = z.output<typeof unavailableSchema>;

export type CallIntent = z.output<typeof callIntentSchema>;

export type DoneReply = Extract<ToolReply, { kind: 'done' }>;

// What a call keeps of an answer until it is recorded.
export interface SentReply {
  readonly text: string;
  readonly data?: JsonValue;

  // The pictures that wait to be saved.
  readonly staged: readonly string[];
}

// It sends null for a call whose answer nixie can't use, once the user said that it did its work.
export type ServerOperation = Operation<
  ServerScope,
  JsonObject,
  ToolOutput,
  Unavailable,
  undefined,
  CallIntent,
  SentReply | null
>;

export type ToolSend = NonNullable<ServerOperation['send']>;

export interface CallParts {
  readonly signIns: Pick<SignIns, 'seal'>;
  readonly files: Pick<Files, 'save' | 'stage'>;
  readonly clock: Clock;

  // How much of a text reply a caller reads.
  readonly textChars: number;
  readonly pickOffer: PickOffer;

  // Why the server takes no call now, or null.
  readonly findTrouble: (serverID: string) => ServerTrouble | null;

  // The server as it stands, or null once it is disconnected.
  readonly findServer: (serverID: string) => ConnectedServer | null;

  // Comes back once a listing of the server worked since nixie started, or once none can for now. False
  // when the signal ended the wait.
  readonly waitForListing: (serverID: string, signal: AbortSignal) => Promise<boolean>;

  // What an attempt of the call last asked the user, by the call's action, or null.
  readonly findAsk: (actionID: string) => CallAsk | null;
  readonly dropAsk: (actionID: string) => void;

  // Keeps what an attempt is about to ask, so the next one knows what the user's yes was about, also
  // after a restart.
  readonly writeAsk: (wired: WiredTx, asked: WaitingAsk) => Promise<void>;
}

export interface WaitingAsk {
  readonly serverID: string;
  readonly actionID: string;
  readonly ask: CallAsk;
}
