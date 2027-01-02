import type { FeatureNetwork, SubjectRef, WiredPort, WiredReadPort } from '@heynixie/kernel';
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
  readonly record: (note: WiredPort<[], void>) => Promise<void>;
  readonly noteRemovalFailed: () => void;
  readonly fetch: FeatureNetwork['fetch'];
  readonly signal: AbortSignal;
}

export interface Listening {
  readonly grantID: string;
  readonly connectionID: string;
  readonly label: string;
  readonly provider: string;
  readonly origin: string;
  readonly uses: readonly SubjectRef[];
  readonly revision: number;
  readonly ask: (asked: Asked, context: ListenerContext) => Promise<string>;
}

export interface Listener {
  readonly providerID: string;
  readonly name: string;
  readonly origin: string;
  readonly defaults: Omit<ListenerValues, 'connectionID'>;
  readonly describe: WiredReadPort<
    [connectionID: string],
    {
      readonly provider: string;
      readonly providerID: string | null;
      readonly label: string;
      readonly origin: string | null;
      readonly uses: readonly SubjectRef[];
      readonly basis: string;
      readonly defaults: Omit<ListenerValues, 'connectionID'>;
    }
  >;
  readonly resolve: WiredReadPort<
    [values: ListenerValues],
    Listening | { readonly kind: string; readonly message: string } | null
  >;
  readonly resolveQueued: WiredReadPort<[grantID: string, model: string], Listening | null>;
  readonly quote: (seconds: number, values: ListenerValues) => number;
}

// oxlint-disable-next-line typescript/consistent-type-definitions -- settings take a type with an index signature
export type ListenerValues = {
  readonly connectionID: string | null;
  readonly model: string;
  readonly dollarsPerSecond: number;
  readonly dollarsPerQuestion: number;
};

interface Charge {
  readonly inference: {
    connectionID: string;
    provider: string;
    model: string;
    purpose: string;
    priceBasis: string;
  };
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
  action_id: string | null;
  event_id: string | null;
}

export type RecordingsTables = SettingsTables<'recordings', 'settings'> & {
  readonly recordings_listener: ListenerRow;
};

export interface RecordingsScope {
  readonly name: 'recordings';
  readonly tables: RecordingsTables;
  readonly subjects: 'recordings.listener' | 'recordings.settings';
}

export type RecordingsSettings = Settings<
  'recordings',
  'settings',
  RecordingsTables,
  ListenerValues
>;
