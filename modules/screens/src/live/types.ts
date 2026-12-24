import type { PageMessage, ScreenMessage } from '@heynixie/screen-page';

export type SizeReport = Omit<Extract<PageMessage, { readonly kind: 'size' }>, 'kind'>;

export type ViewReport = Extract<PageMessage, { readonly kind: 'views' }>['views'][number];

// One open tab.
export interface LiveTab {
  readonly screenID: string;
  readonly sessionID: string;
  readonly send: (message: ScreenMessage) => void;
}

export interface PageError {
  readonly atMs: number;
  readonly message: string;
}

export interface LiveView extends ViewReport {
  readonly atMs: number;
}

// What nixie knows of the open tabs, which it holds in memory alone.
export interface LiveScreens {
  readonly addTab: (tab: LiveTab) => void;
  readonly removeTab: (tab: LiveTab, nowMs: number) => void;
  readonly listTabs: (screenID: string) => readonly LiveTab[];
  readonly isOnline: (screenID: string, nowMs: number) => boolean;

  // whether a tab of the screen was open since nixie started
  readonly wasSeen: (screenID: string) => boolean;

  // The latest from a tab that draws the screen, or else from any.
  readonly pickSize: (screenID: string) => SizeReport | null;
  readonly setSize: (tab: LiveTab, size: SizeReport, nowMs: number) => void;
  readonly setViews: (tab: LiveTab, views: readonly ViewReport[], nowMs: number) => void;

  // The open pages of one shown thing that were heard from lately, over every tab.
  readonly listViews: (shownID: string, nowMs: number) => readonly LiveView[];
  readonly addError: (shownID: string, error: PageError) => void;
  readonly listErrors: (shownID: string) => readonly PageError[];

  // Forgets what a removed screen left.
  readonly removeScreen: (screenID: string) => void;

  // Runs once something of any screen may have changed, until the returned function is called.
  readonly subscribe: (onChange: () => void) => () => void;
  readonly notify: () => void;
}
