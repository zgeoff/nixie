import type { FeatureNetwork, SealedSecret, WiredPort } from '@heynixie/kernel';
import type { SecretHandle, Sites } from '@heynixie/secrets';
import type { Settings, SettingsTables } from '@heynixie/settings';

// What the listener is asked: a whole file, and the part that the question is about.
export interface Asked {
  readonly model: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mediaType: string;
  readonly question: string;

  // null for an end of the part that the question left out.
  readonly fromMs: number | null;
  readonly toMs: number | null;
}

export interface ListenerContext {
  readonly fetch: FeatureNetwork['fetch'];

  // The user's key, which only a request to the listener's own origin may carry.
  readonly secret: SealedSecret;
  readonly signal: AbortSignal;
}

// The model that listens. Its adapter imports nothing from here: its type fits by shape.
export interface Listener {
  // What the page and a card call it.
  readonly name: string;
  readonly origin: string;

  // Where the key may go, and the header it goes in.
  readonly keySites: Sites;

  // What a setting left alone has.
  readonly defaults: ListenerValues;

  // Gives the answer, or throws SendRefusedError with the sentence for the assistant. changed is
  // 'nothing' only when the service billed nothing, and canClear then says that another try may work.
  // Any other error keeps its charge.
  readonly ask: (asked: Asked, context: ListenerContext) => Promise<string>;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- settings take a type with an index signature
export type ListenerValues = {
  readonly model: string;
  readonly dollarsPerSecond: number;
  readonly dollarsPerQuestion: number;
};

export interface Charge {
  readonly key: string;

  // null for a price that nobody knows.
  readonly dollars: number | null;
}

// What the feature needs of whoever records what a question costs.
export interface PaidPort {
  // Records a key's cost once, and refuses nothing.
  readonly charge: WiredPort<[charge: Charge], void>;

  // false takes the cost back out.
  readonly settle: WiredPort<[key: string, mayBeBilled: boolean], void>;
}

interface ListenerRow {
  // Always 1, so there is one row at most.
  id: number;
  subject_id: string;
  key_ref: string;
}

export type RecordingsTables = SettingsTables<'recordings', 'settings'> & {
  readonly recordings_listener: ListenerRow;
};

export interface RecordingsScope {
  readonly name: 'recordings';
  readonly tables: RecordingsTables;
  readonly subjects: 'recordings.listener' | 'recordings.settings';
}

export type Keys = SecretHandle;

export type RecordingsSettings = Settings<
  'recordings',
  'settings',
  RecordingsTables,
  ListenerValues
>;
