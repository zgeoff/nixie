import type { FeatureKit, SubjectRef, WiredPort, WiredReadPort } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import type { SettingsTables } from '@heynixie/settings';
import type { ReadZone } from '@heynixie/timers';
import type { z } from 'zod';
import type { notificationsValuesSchema } from './settings/notifications-values-schema.ts';

export interface WaitingItem {
  readonly subject: SubjectRef;

  // The same subject with a later time counts as new.
  readonly sinceMs: number;

  // urgent passes quiet hours.
  readonly level: 'silent' | 'alert' | 'urgent';

  // What a notice says of it.
  readonly text: string;

  // When the text last changed while the item waited. A notice then replaces the old words with no
  // sound.
  readonly rewordedAtMs?: number;

  // The page of nixie that a tap on the notice opens for it. Left out, the approvals.
  readonly page?: string;
}

export interface WaitingRead {
  readonly items: readonly WaitingItem[];

  // When the answer changes with no event, or null when it doesn't.
  readonly nextAtMs: number | null;
}

export interface WaitingSource {
  // The subject types whose events can change the answer.
  readonly wakesOn: readonly string[];
  readonly read: WiredReadPort<[], WaitingRead>;
}

export interface Ring {
  // A path of nixie that names the ring, such as /threads/orchard?ring=cq4t7w.
  readonly link: string;
  readonly endsAtMs: number;

  // The call that rings.
  readonly cause: SubjectRef;
}

export interface CallPorts {
  // While it is true, no count goes out.
  readonly isLive: WiredReadPort<[], boolean>;

  // A ring that ended sends nothing.
  readonly isRinging: WiredReadPort<[cause: SubjectRef], boolean>;

  // Hears once that every push of a ring has ended, and how many browsers it reached.
  readonly onRung: WiredPort<
    [rung: { readonly cause: SubjectRef; readonly reached: number }],
    void
  >;
}

export interface NotificationsOptions {
  readonly sources: readonly WaitingSource[];

  // Where nixie's pages are, or null when it serves none. Then no browser can turn them on.
  readonly origin: string | null;

  // The zone that quiet hours are in.
  readonly readZone: ReadZone;

  // How long nixie waits for more before it tells you.
  readonly batchSeconds: number;

  // How long after a page was last on screen an alert waits.
  readonly presenceSeconds: number;

  // The session that asks, from the cause of its action.
  readonly pickSessionID: (cause: readonly SubjectRef[]) => string | null;

  // The path of nixie that a tap on a message opens, by what caused the action that sends it.
  readonly readLink: WiredReadPort<[cause: readonly SubjectRef[]], string>;
  readonly isSessionLive: WiredReadPort<[sessionID: string], boolean>;

  // When a page of nixie last said that it is on screen.
  readonly readLastShownAtMs: () => number | null;

  // Left out, nothing rings and no call is live.
  readonly calls?: CallPorts;
}

// Words that nixie sends to your phone, apart from the notice of what waits.
export interface Message {
  readonly text: string;

  // true sends it within quiet hours too.
  readonly isUrgent: boolean;

  // The path of nixie that a tap opens.
  readonly link: string;
}

// All that a push holds.
export interface PushPayload {
  readonly text: string;
  readonly link: string;
  readonly isLoud: boolean;

  // Keeps a message from being replaced by another notice. Left out, the service worker picks one.
  readonly tag?: string;
}

// What a browser gives nixie, once nixie has checked it.
export interface Registration {
  readonly endpoint: string;
  readonly origin: string;
  readonly p256dh: string;
  readonly auth: string;
}

export type NotificationsValues = z.output<typeof notificationsValuesSchema>;

export type QuietHours = NonNullable<NotificationsValues['quietHours']>;

export interface KeysRow {
  subject_id: string;
  key_ref: string;
  public_key: string;
}

export interface BrowserRow {
  browser_id: string;
  session_id: string;

  // The event that seals its registration.
  event_id: string;

  // How many times it registered, which a late answer about an older registration compares.
  registrations: number;
}

export type NoticeLevel = 'silent' | 'alert';

export interface NoticeRow {
  notice_id: string;
  seq: number;
  kind: 'count' | 'ring' | 'message';
  level: NoticeLevel;

  // 1 for one that passes quiet hours.
  is_urgent: number;
  count: number;

  // The count that a browser got from it, or null when none has.
  told_count: number | null;

  // Since this notice, 1 once an alert is held, and 0 once that one has nothing left to tell of.
  is_alert_held: number | null;

  // The items it covers, as JSON.
  covers: string;
  link: string | null;
  ends_at_ms: number | null;
  cause_type: string | null;
  cause_id: string | null;

  // The event that seals a message's words, or null for any other notice.
  event_id: string | null;
}

// asked: no outcome yet. held: a call, a page on screen or quiet hours stopped it. nothing: it had
// nothing to say. off: the browser was off by then. refused: its action ended with no send.
export type PushState =
  | 'asked'
  | 'sent'
  | 'failed'
  | 'held'
  | 'nothing'
  | 'gone'
  | 'off'
  | 'refused';

export type PushEnd = Exclude<PushState, 'asked'>;

export interface PushRow {
  notice_id: string;
  browser_id: string;
  notice_seq: number;
  state: PushState;
  resume_id: string | null;
  tries_left: number | null;
}

export type NotificationsTables = SettingsTables<'notifications', 'settings'> & {
  readonly notifications_keys: KeysRow;
  readonly notifications_browsers: BrowserRow;
  readonly notifications_notices: NoticeRow;
  readonly notifications_pushes: PushRow;
};

export interface NotificationsScope {
  readonly name: 'notifications';
  readonly tables: NotificationsTables;
  readonly subjects:
    | 'notifications.settings'
    | 'notifications.keys'
    | 'notifications.browser'
    | 'notifications.notice';
}

export type NotificationsKit = FeatureKit<NotificationsScope, { readonly pushKeys: SecretHandle }>;

// An item that a notice told you of.
export interface CoveredItem {
  readonly type: string;
  readonly id: string;
  readonly sinceMs: number;
  readonly rewordedAtMs?: number | undefined;

  // No notice before it had covered the item.
  readonly isNew: boolean;
}
