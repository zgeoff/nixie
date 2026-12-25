import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { COMPUTER_KINDS } from '../constants.ts';
import type { ComputerScope, ViewRow } from '../types.ts';
import { viewPayload } from './view-payload.ts';
import type { ViewPayload } from './view-payload.ts';

interface SavedBase {
  readonly viewID: string;
  readonly guest: string;

  // where the view stands in the log
  readonly seq: number;
  readonly pictureID: string | null;
  readonly textID: string | null;
}

export type SavedPage = SavedBase &
  Extract<ViewPayload, { kind: 'page' }> & {
    readonly tab: string;

    // how many documents the tab had shown
    readonly page: number;
  };

export type SavedScreen = SavedBase & Extract<ViewPayload, { kind: 'screen' }>;

export type SavedView = SavedPage | SavedScreen;

// A view as it was saved, or null for one that is unknown or forgotten.
export async function readView(
  tx: ReadTx<ComputerScope>,
  viewID: string,
): Promise<SavedView | null> {
  const row = await tx.db
    .selectFrom('computer_views')
    .selectAll()
    .where('view_id', '=', viewID)
    .executeTakeFirst();

  return row === undefined ? null : openView(tx, row);
}

// The newest view of a tab, or null for one that no view shows.
export async function readTabView(
  tx: ReadTx<ComputerScope>,
  tab: string,
): Promise<SavedPage | null> {
  const row = await tx.db
    .selectFrom('computer_views')
    .selectAll()
    .where('tab', '=', tab)
    .where('kind', '=', 'page')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const view = row === undefined ? null : await openView(tx, row);

  return view?.kind === 'page' ? view : null;
}

// The newest view of the screen with the tab in front, or null.
export async function readScreenOf(
  tx: ReadTx<ComputerScope>,
  tab: string,
): Promise<{ readonly seq: number; readonly address: string } | null> {
  const row = await tx.db
    .selectFrom('computer_views')
    .selectAll()
    .where('tab', '=', tab)
    .where('kind', '=', 'screen')
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  const view = row === undefined ? null : await openView(tx, row);

  return view?.kind === 'screen' && view.front.kind === 'browser'
    ? { seq: view.seq, address: view.front.address }
    : null;
}

async function openView(tx: ReadTx<ComputerScope>, row: ViewRow): Promise<SavedView | null> {
  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    return null;
  }

  const payload = parseStored(COMPUTER_KINDS.viewed, viewPayload, opened.payload);

  const saved = {
    viewID: row.view_id,
    guest: row.guest,
    seq: row.seq,
    textID: row.text_id,
    pictureID: row.picture_id,
  };

  if (payload.kind === 'screen') {
    return { ...saved, ...payload };
  }

  return row.tab === null || row.page === null
    ? null
    : { ...saved, ...payload, tab: row.tab, page: row.page };
}
