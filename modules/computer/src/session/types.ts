import type { GuestAsk, GuestReply, Hello } from '@heynixie/computer-wire';
import type { Guest } from '@heynixie/sandbox';
import type { FoundPage } from '@heynixie/secrets';

export interface AskOptions {
  readonly checkDownload?: (origin: string) => Promise<boolean>;
  readonly signal: AbortSignal;

  // Gives the values to type once the guest found the page, or null to type nothing.
  readonly openFill?: (page: FoundPage) => Promise<readonly TypedValue[] | null>;
}

interface TypedValue {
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
  readonly checksDownloads: boolean;
  readonly readsReceipts: boolean;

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

// What a connection to the guest needs of the store.
export interface DesktopFacts {
  // Names this start of nixie to the guest.
  readonly nixie: string;

  // the sites whose sign-ins are to go before anything else happens
  readonly origins: readonly string[];
  readonly clearingIDs: readonly string[];
}

// What one start of nixie keeps of its guests.
export interface DesktopRun {
  // Names the start to the guest. The first act that needs it sets it.
  id: string | null;

  // the highest number of a tab that this start heard of, or 0
  lastTab: number;

  // Whether a guest said that its disk is new, and no result told the assistant yet. The guest says it
  // once, to whoever connects first, such as the live view.
  hasNewDisk: boolean;
}

export interface PreviewSource {
  readonly sandbox: Pick<Guest, 'spawn'>;
  readonly hello: Omit<Hello, 'kind'> & { readonly previewGuest: string };
}

export interface DesktopPreviews {
  readonly offer: (source: PreviewSource) => () => void;
  readonly subscribe: (listener: (source: PreviewSource | null) => void) => () => void;
}
