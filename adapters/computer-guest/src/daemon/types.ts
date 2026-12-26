import type {
  FromGuest,
  GuestAsk,
  GuestQuestion,
  GuestReply,
  Hello,
} from '@heynixie/computer-wire';
import type { VNCLink, VNCLinkEvents } from '../vnc/types.ts';

export type FillNews = Omit<Extract<FromGuest, { kind: 'fill-news' }>, 'kind'>;

export interface TypedValue {
  readonly control: string;
  readonly value: string;
}

export type FoundFill = Omit<Extract<GuestQuestion, { kind: 'open-fill' }>, 'kind' | 'ask'>;

// What the daemon gives the work of one ask.
export interface AskContext {
  readonly checkDownload?: (origin: string) => Promise<boolean>;

  // aborted once nobody waits for the reply
  readonly signal: AbortSignal;

  // Asks nixie to open the values of a fill. Null when nixie opens nothing, or left before it answered.
  readonly openFill: (found: FoundFill) => Promise<readonly TypedValue[] | null>;
}

// The desktop as the daemon drives it.
export interface Desk {
  readonly answer: (ask: GuestAsk, context: AskContext) => Promise<GuestReply>;
  readonly openScreen: (events: VNCLinkEvents) => Promise<VNCLink>;

  // closes the browser first, so that its cookies reach the disk
  readonly stop: () => Promise<void>;
}

export interface CheckedRequest {
  readonly url: string;
  readonly text: string;
}

export interface DeskStart {
  readonly hello: Hello;

  // Asks nixie whether a request may go. The answer is why it may not, or null.
  readonly checkRequest: (request: CheckedRequest) => Promise<string | null>;
  readonly sendNews: (news: FillNews) => void;
}
