import type { Front, GuestPage } from '@heynixie/computer-wire';
import type { StagedFile } from '@heynixie/files';
import type { ActRefusalKind } from './act-refusal.ts';
import type { PageView } from './page-view.ts';

// A page as an attempt read it, with its words and its picture stored and not yet kept.
export interface StagedPage {
  readonly page: Omit<GuestPage, 'picture' | 'text'>;
  readonly text: string;
  readonly files: StagedViewFiles;
}

export interface StagedViewFiles {
  readonly text: StagedFile | null;
  readonly picture: StagedFile | null;
}

// What an attempt says of the opening it used.
export interface OpenedBy {
  readonly guest: string;
  readonly isNewDisk: boolean;

  // Whether the action opened the desktop by its own right, which the next acts then use.
  readonly isOwn: boolean;
}

export interface PageRead {
  readonly kind: 'page';
  readonly opened: OpenedBy;
  readonly staged: StagedPage;
  readonly front: Front;
  readonly isAtEnd: boolean | null;

  // Why a challenge on the page still stands, or null when the page has none.
  readonly challenge: string | null;

  // The picture of one control, which the answer shows in place of the page's.
  readonly shown?: StagedFile;

  // The file that a download saved, under the desktop's folder.
  readonly saved?: { readonly path: string; readonly bytes: number };
}

// What an attempt gives its record.
export type PageSent = ActRefused | PageRead | { readonly kind: 'saved'; readonly view: PageView };

export interface ActRefused {
  readonly kind: 'refused';
  readonly reason: ActRefusalKind;
  readonly message: string;

  // The page as it now is, for an act decided on an older one.
  readonly page: PageRead | null;
}
