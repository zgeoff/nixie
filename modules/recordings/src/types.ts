import type { FeatureNetwork, SealedSecret, WiredPort, WiredReadPort } from '@heynixie/kernel';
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

  // What a setting left alone has. dollarsPerQuestion is also the least that a question may be priced
  // at, because a lower price makes the allowance count less than the service bills.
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

export type Period = 'day' | 'week' | 'month';

interface NoRoom {
  readonly kind: 'no-room';
  readonly period: Period;

  // The date the tool works again, such as 2026-11-04, or null when it waits for the user.
  readonly resetsOn: string | null;
}

export type Room = { readonly kind: 'room' } | NoRoom;

// What the feature needs of whoever keeps its allowance.
export interface PaidPort {
  readonly readRoom: WiredReadPort<[dollars: number], Room>;
  readonly charge: WiredPort<[charge: { readonly key: string; readonly dollars: number }], Room>;

  // false gives the money back.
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
