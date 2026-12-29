import type { SubjectRef } from '@heynixie/kernel';
import type { DesktopFacts } from '../session/types.ts';
import type { SavedPage } from '../state/read-view.ts';

// What may open the desktop for work on a page, as it stands when the view is read.
interface DesktopOpening {
  readonly actionIDs: readonly string[];
  readonly facts: DesktopFacts;
}

// A page as the assistant saw it, for a feature that types into it.
export interface BrowserView {
  // the tab and the page it showed, such as t2.7
  readonly tab: string;
  readonly guest: string;

  // Null when nothing may open the desktop, or nixie restarted since.
  readonly opening: DesktopOpening | null;

  // such as https://tide.example
  readonly origin: string;
  readonly host: string;
  readonly desktop: SubjectRef;
  readonly picture: SubjectRef | null;

  // Each control with its place on the picture, so a card can mark the one that an act presses, and
  // with its frame's depth and its form, so a fill types into the form that the control submits.
  readonly controls: readonly Pick<
    SavedPage['controls'][number],
    'control' | 'depth' | 'form' | 'frameIndex' | 'point' | 'postsTo'
  >[];

  // Each field a password or a card could go in, picked by the guest. The assistant picks none.
  readonly fields: SavedPage['fields'];
  readonly total: SavedPage['total'];
}

export interface Landing {
  readonly origin: string;

  // Without what follows a ? or a #, where a form can put a password.
  readonly address: string;
  readonly hasMoved: boolean;
  readonly hasPasswordField: boolean;
  readonly hasCardField: boolean;
  readonly bankCheck: 'none' | 'passed' | 'timeout';
  readonly text?: string;
}

// What a client shows as waiting for the user, in the shape that notifications read.
export interface WaitingAsks {
  readonly items: readonly {
    readonly subject: SubjectRef;
    readonly sinceMs: number;
    readonly level: 'alert';

    // What a notice says of it.
    readonly text: string;
  }[];
  readonly nextAtMs: number | null;
}
