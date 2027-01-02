import type { ActionOrigin, Clock, WiredReadPort } from '@heynixie/kernel';
import type { SandboxLimits } from '@heynixie/sandbox';
import type { SecretsService } from '@heynixie/secrets';
import type { ReadActionThread } from '@heynixie/threads';
import type { ChallengeSolver } from './challenge/types.ts';

export type PageChecks = SecretsService['unsealing']['pageChecks'];

interface ShownSite {
  readonly host: string;

  // the thread that would read of it
  readonly threadID: string;
  readonly atMs: number;
}

export interface ComputerOptions {
  // The computer image's name in the sandbox runtime. Null for a nixie with no computer, whose
  // records stay.
  readonly image: string | null;
  readonly limits: SandboxLimits;

  // Says when the last input of a take-over was, and when a view was opened.
  readonly clock: Clock;

  // The thread that an action came from, which hears of the desktop that it asked about or used.
  readonly readActionThread: ReadActionThread;

  // The thread that takes the news of a thread: itself, or for a call that ended, the inbox of the
  // agent in the thread that the call came from.
  readonly readNewsInbox: WiredReadPort<[threadID: string], string>;

  // What a typed text or an address must not hold, and what the browser may let out of a page.
  readonly scanText: SecretsService['scanText'];
  readonly pageChecks: PageChecks;

  readonly readLinkAddress: WiredReadPort<
    [action: Pick<ActionOrigin, 'cause'>, linkID: string],
    string | null
  >;

  // Whether a rule keeps the agent of that thread from reading a site. It answers for a page that
  // somebody else opened.
  readonly isSiteDenied: WiredReadPort<[site: ShownSite], boolean>;

  // Null hands every challenge over to the user.
  readonly solver: ChallengeSolver | null;

  // The language that sites see. Left out, the browser's own.
  readonly locale?: string;
  readonly timeZone: () => string;

  // The configured name of the user, as the messages about the desktop call them.
  readonly ownerName: string;

  // How long a take-over lasts with no input.
  readonly handBackAfterMs: number;

  // How long an ask to take over stands.
  readonly handOverLapsesAfterMs: number;
}

// State. The tables hold IDs, times and names of tabs. What a page said stays in sealed events and in
// files.
interface ViewsTable {
  view_id: string;
  event_id: string;
  seq: number;
  kind: 'page' | 'screen';

  // the guest whose tab it showed
  guest: string;

  // null for a view of the screen with no browser in front
  tab: string | null;
  page: number | null;

  // the files with its words and its picture
  text_id: string | null;
  picture_id: string | null;
  viewed_at_ms: number;

  // the action that made the view, or null for a view that says none
  action_id: string | null;
}

// Each finished action that opened the desktop by itself. A row stays when its action is forgotten.
interface OpeningsTable {
  action_id: string;
  event_id: string;
  seq: number;
  opened_at_ms: number;
}

// Sites whose sign-ins are to go from the browser. A row goes once they have.
interface SitesToClearTable {
  clearing_id: string;
  event_id: string;
}

// One row for the one desktop.
interface ControlTable {
  desktop_id: string;

  // the log's seq of the newest event that says files may have changed, or 0
  files_changed_seq: number;

  // the open page of the user that holds the desktop, or null
  held_by: string | null;
  held_since_ms: number | null;

  // the thread that heard of the take-over, or null when none did
  held_thread: string | null;

  // of the newest take-over or hand-back, or 0
  held_seq: number;

  // the newest hand-back, or null once its event is erased
  handed_back_event_id: string | null;
  ask_event_id: string | null;
  ask_thread: string | null;
  asked_at_ms: number | null;
  ask_lapses_at_ms: number | null;

  // of the newest ask or its end, or 0
  ask_seq: number;
}

export interface ComputerTables {
  computer_views: ViewsTable;
  computer_openings: OpeningsTable;
  computer_sites_to_clear: SitesToClearTable;
  computer_control: ControlTable;
}

export interface ComputerScope {
  readonly name: 'computer';
  readonly tables: ComputerTables;
  readonly subjects: 'computer.desktop' | 'computer.view' | 'computer.clearing';
}

export type ViewRow = Readonly<ViewsTable>;

export type ControlRow = Readonly<ControlTable>;
