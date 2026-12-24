import type { GuestAsk, GuestReply } from '@heynixie/computer-wire';
import type { FoundPage } from '@heynixie/secrets';

export interface AskOptions {
  readonly signal: AbortSignal;

  // Gives the values to type once the guest found the page, or null to type nothing.
  readonly openFill?: (page: FoundPage) => Promise<readonly TypedValue[] | null>;
}

export interface TypedValue {
  readonly control: string;
  readonly value: string;
}

export interface ScreenStream {
  readonly send: (bytes: Uint8Array) => Promise<void>;
  readonly stop: () => void;
}

export interface ScreenListener {
  readonly onBytes: (bytes: Uint8Array) => void;
  readonly onEnded: () => void;
}

// One connection to the program that runs on the desktop.
export interface GuestConnection {
  // Every tab belongs to the guest that opened it.
  readonly guest: string;

  // Whether nothing was ever on this disk.
  readonly isNewDisk: boolean;

  readonly ask: (ask: GuestAsk, options: AskOptions) => Promise<GuestReply>;

  // At most one look at the screen at a time.
  readonly watch: (listener: ScreenListener) => Promise<ScreenStream>;

  // Settles once the connection has ended, whoever ended it.
  readonly ended: Promise<void>;
  readonly close: () => Promise<void>;
}
