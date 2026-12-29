// One address that a page on a screen declared.
export interface PageSourceTarget {
  readonly screenID: string;
  readonly shownID: string;

  // the revision of the widget that declared it
  readonly revision: number;
  readonly url: string;
  readonly within: string | undefined;

  // null for one that is read once
  readonly refreshMinutes: number | null;

  // The later of the actions that placed the page and published it, which stands in for your answer
  // when you did or approved it.
  readonly coveredBy: string;

  // Whether a tab of the screen is open, and the screen is on.
  readonly isActive: boolean;
}
