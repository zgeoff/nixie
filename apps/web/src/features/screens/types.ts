import type { OutputOf } from '@heynixie/contract';
import type { PageMessage, Scene, ScenePage, ScreenMessage } from '@heynixie/screen-page';

export type AreaSize = Omit<Extract<PageMessage, { readonly kind: 'size' }>, 'kind' | 'isDrawn'>;

export type PageView = Extract<PageMessage, { readonly kind: 'views' }>['views'][number];

// connecting: also while the connection is away and opens again by itself.
type ScreenConnection = 'connecting' | 'open' | 'refused';

export interface ScreenState {
  readonly connection: ScreenConnection;

  // The last one that came, which stays while the connection is away.
  readonly scene: Scene | null;
}

// Something for the page of one shown thing.
export type PageNotice = Extract<ScreenMessage, { readonly kind: 'message' | 'source-changed' }>;

export type DataAnswer =
  | {
      readonly kind: 'whole';
      readonly status: number;
      readonly type: string;
      readonly body: string;
      readonly fetchedAt: string;
    }
  | { readonly kind: 'refused'; readonly code: string };

export type ReportingPage = Pick<ScenePage, 'shownID' | 'revision'>;

// The screen of this browser, over the one connection that its tab holds.
export interface ScreenFeed {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly readState: () => ScreenState;

  // Tells the listener of each notice from now on, until the returned function runs.
  readonly subscribeToNotices: (onNotice: (notice: PageNotice) => void) => () => void;

  // The size of the area that draws the screen, or null once none does.
  readonly setDrawnSize: (size: AreaSize | null) => void;
  readonly setWindowSize: (size: AreaSize) => void;

  // An open page says what it listens to, and null once it is gone.
  readonly setView: (viewID: string, view: Omit<PageView, 'viewID'> | null) => void;
  readonly reportError: (page: ReportingPage, message: string) => void;

  // The last reply that nixie holds for an address the page declared.
  readonly readData: (shownID: string, url: string) => Promise<DataAnswer>;
}

// What the page of a widget sent.
export interface PageTap {
  readonly region: string;
  readonly page: ScenePage;
  readonly name: string;
  readonly data: unknown;
  readonly wantsWake: boolean;
}

export type ListedScreen = OutputOf<'screens.list'>[number];

export type ListedWidget = OutputOf<'screens.list-widgets'>[number];

export type Placement = ListedWidget['instances'][number]['placements'][number];
