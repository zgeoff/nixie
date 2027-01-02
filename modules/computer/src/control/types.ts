import type { DesktopFacts, GuestConnection } from '../session/types.ts';

// What a page that shows the live view hears beside the screen's bytes. On moving, the desktop moves to
// a new version, so the page tries again in a moment. On failed, it could not be reached. A control
// says who holds the desktop: the page that hears it, another one, or nobody.
export type PageNews =
  | { readonly kind: 'idle' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'preview'; readonly generation: number }
  | { readonly kind: 'moving' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'control'; readonly holder: 'here' | 'elsewhere' | 'nobody' };

// An open page with the live view.
interface LiveWatch {
  readonly guest: GuestConnection;

  // Lifts every key and button that the page still presses.
  readonly releaseInput: () => Promise<void>;
  readonly tell: (news: PageNews) => void;

  // the newest use of the desktop when the page asked for the view
  readonly usedSeq: number;
}

// What the live view needs of the store, read as its operation ran, because the connection itself
// reads nothing.
export type ExpectedWatch =
  | { readonly atMs: number; readonly preview: true }
  | {
      readonly atMs: number;
      readonly preview: false;
      readonly facts: DesktopFacts;

      // The newest use of the desktop when the page asked to watch, or 0.
      readonly usedSeq: number;
    };

export interface LiveHolder {
  readonly connectionID: string;
  lastInputAtMs: number;
  hasInput: boolean;

  // when the page closed, or null while it is open
  closedAtMs: number | null;
}

// The live views and the take-over of this start of nixie. A restart ends every one of them.
export interface LiveDesk {
  readonly expected: Map<string, ExpectedWatch>;

  // The pages whose connection came, and that wait for the desktop's screen.
  readonly opening: Set<string>;
  readonly watches: Map<string, LiveWatch>;

  // The last viewer's connection, without its screen, until the worker can join the first opening.
  pendingConnection: AsyncDisposable | null;

  // The page that holds the desktop, or null. Its input stops a moment before the take-over ends.
  holder: LiveHolder | null;

  // Who heard that the user watches, until they hear that nobody does: a thread, or no thread. Null
  // while nobody watches.
  toldWatched: { readonly threadID: string | null } | null;

  // When the newest take-over ended, or null.
  handedBackAtMs: number | null;
}
