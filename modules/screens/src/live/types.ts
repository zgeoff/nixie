import type { PageMessage, ScenePage, ScreenMessage } from '@heynixie/screen-page';

export type SizeReport = Omit<Extract<PageMessage, { readonly kind: 'size' }>, 'kind'>;

export type ViewReport = Extract<PageMessage, { readonly kind: 'views' }>['views'][number];

// One open tab.
export interface LiveTab {
  readonly screenID: string;
  readonly send: (message: ScreenMessage) => void;
}

// The page of one shown thing, in the revision that it runs.
export interface RevisionPage {
  readonly shownID: string;
  readonly revision: number;
}

export interface PageError {
  readonly atMs: number;
  readonly message: string;
}

export interface LiveView extends ViewReport {
  // Each is null while nixie doesn't know it, such as for a page that connects again with older inputs.
  readonly revision: number | null;
  readonly inputs: ScenePage['inputs'];
  readonly atMs: number;
}

// What nixie knows of the open tabs, which it holds in memory alone.
export interface LiveScreens {
  // Counts the screen as online from now, for a tab that is about to open.
  readonly expectTab: (screenID: string, nowMs: number) => void;
  readonly addTab: (tab: LiveTab) => void;
  readonly removeTab: (tab: LiveTab, nowMs: number) => void;
  readonly listTabs: (screenID: string) => readonly LiveTab[];
  readonly isOnline: (screenID: string, nowMs: number) => boolean;

  // When the last tab of the screen closed, or null for one that had none since nixie started.
  readonly pickClosedAtMs: (screenID: string) => number | null;

  // The latest from a tab that draws the screen, or else from any.
  readonly pickSize: (screenID: string) => SizeReport | null;
  readonly setSize: (tab: LiveTab, size: SizeReport, nowMs: number) => void;

  // Takes the pages that the tab was last sent, which tell the revision and the inputs of a view.
  readonly setViews: (
    tab: LiveTab,
    views: readonly ViewReport[],
    pages: readonly ScenePage[],
    nowMs: number,
  ) => void;

  // The open pages of one shown thing that were heard from lately, over every tab.
  readonly listViews: (shownID: string, nowMs: number) => readonly LiveView[];

  // The revision that the tab's own page of one shown thing runs, or null while nixie doesn't know it.
  readonly pickRevision: (tab: LiveTab, shownID: string) => number | null;

  // Errors are held for each revision apart, so a publish leaves those of the older one behind.
  readonly addError: (page: RevisionPage, error: PageError) => void;
  readonly listErrors: (page: RevisionPage) => readonly PageError[];

  // Forgets what a removed screen left.
  readonly removeScreen: (screenID: string) => void;

  // Keeps that a file was forgotten, so a page that holds it is loaded again without it.
  readonly addForgottenFile: (fileID: string) => void;
  readonly isForgottenFile: (fileID: string) => boolean;

  // Runs once something of any screen may have changed, until the returned function is called.
  readonly subscribe: (onChange: () => void) => () => void;
  readonly notify: () => void;
}
