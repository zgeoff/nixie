import type { CoveredItem, NoticeLevel, PushState } from '../types.ts';

export interface ToldNotice {
  readonly level: NoticeLevel;
  readonly covers: readonly CoveredItem[];
  readonly pushes: readonly PushState[];

  // A browser got its count, or may have.
  readonly isTold: boolean;

  // Whether a round said since that an alert is held, or that none is any more. null: neither.
  readonly isAlertHeld: boolean | null;
}

export interface NoticeState {
  // The items that need no notice any more.
  readonly covered: readonly CoveredItem[];

  // The covered items that an alert brought and that no browser has got yet, because the push service
  // was busy.
  readonly unheard: readonly CoveredItem[];

  // An alert waits for a page, a call or quiet hours to end.
  readonly isAlertHeld: boolean;

  // An alert is still on its way, and no browser has got it.
  readonly isAlertPending: boolean;

  // The notice reached no browser, because something held it back.
  readonly isMissed: boolean;
}

// What the last notice leaves to do. One that was held back and reached nobody told nothing, so the
// items that it brought are new again, and an item whose words changed still shows the old ones.
export function pickNoticeState(notice: ToldNotice | null): NoticeState {
  if (notice === null) {
    return {
      covered: [],
      unheard: [],
      isAlertHeld: false,
      isAlertPending: false,
      isMissed: false,
    };
  }

  const isAlert = notice.level === 'alert';
  const isPending = !notice.isTold && notice.pushes.includes('asked');
  const isMissed = !notice.isTold && !isPending && notice.pushes.includes('held');

  return {
    covered: isMissed ? dropUntold(notice.covers) : notice.covers,
    unheard: isAlert && isPending ? notice.covers.filter((item) => item.isNew) : [],
    isAlertHeld: notice.isAlertHeld ?? (isAlert && isMissed),
    isAlertPending: isAlert && isPending,
    isMissed,
  };
}

function dropUntold(covers: readonly CoveredItem[]): readonly CoveredItem[] {
  return covers
    .filter((item) => !item.isNew)
    .map((item) => {
      const { rewordedAtMs: _, ...told } = item;

      return told;
    });
}
