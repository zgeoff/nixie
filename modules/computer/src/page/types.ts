import type { Front, GuestPage } from '@heynixie/computer-wire';
import type { StagedFile } from '@heynixie/files';

// A page as an attempt read it, with its words and its picture stored and not yet kept.
export interface StagedPage {
  readonly page: Omit<GuestPage, 'picture' | 'text'>;
  readonly text: string;
  readonly files: StagedViewFiles;
}

interface StagedViewFiles {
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

  // Why part of the page was left out, or null for a page that is whole.
  readonly leftOut: string | null;

  // The picture of one control, which the answer shows in place of the page's.
  readonly shown?: StagedFile;

  // The file that a download saved, under the desktop's folder.
  readonly saved?: { readonly path: string; readonly bytes: number };
}
