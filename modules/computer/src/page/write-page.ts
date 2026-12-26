import type { Files } from '@heynixie/files';
import type { WriteTx } from '@heynixie/kernel';
import type { ActIntent } from '../act/act-intent.ts';
import { COMPUTER_KINDS, PART_CHARACTERS, VIEW_SUBJECT_TYPE } from '../constants.ts';
import { tellNewDisk } from '../session/tell-new-disk.ts';
import type { DesktopRun } from '../session/types.ts';
import type { ViewPayload } from '../state/view-payload.ts';
import { writeOpened } from '../state/write-opened.ts';
import type { ComputerScope } from '../types.ts';
import { collectTextParts } from './collect-text-parts.ts';
import { formatPageText } from './format-page-text.ts';
import type { PageView } from './page-view.ts';
import type { PageRead } from './types.ts';

// What an answer leaves out of the page. words: its status too, so only the picture says what shows.
export type LeftOut = 'nothing' | 'status' | 'words';

export interface PageWrite {
  readonly by: ActIntent;
  readonly read: PageRead;
  readonly as: 'controls' | 'text';
  readonly leavesOut: LeftOut;
  readonly showsPicture: boolean;
  readonly run: DesktopRun;
}

// Saves the page that an act read as a view, and answers with it.
export async function writePage(
  tx: WriteTx<ComputerScope>,
  files: Pick<Files, 'save'>,
  write: PageWrite,
): Promise<PageView> {
  const opened = write.read.opened;
  const staged = write.read.staged;
  const page = staged.page;

  if (opened.isOwn) {
    await writeOpened(tx, { ...write.by, isNewDisk: opened.isNewDisk });
  }

  const payload: ViewPayload = {
    kind: 'page',
    address: page.address,
    title: page.title,
    controls: page.controls,
    fields: page.fields,
    total: page.total,
    frames: page.frames,
  };

  const view = tx.newSubject(VIEW_SUBJECT_TYPE);

  await tx.append({
    kind: COMPUTER_KINDS.viewed,
    subject: view,
    copies: [],
    clear: {
      kind: 'page',
      guest: opened.guest,
      tab: page.tab,
      page: page.page,
      text: staged.files.text?.staged ?? null,
      picture: staged.files.picture?.staged ?? null,
    },
    payload,
  });

  const shown = write.read.shown ?? staged.files.picture;

  for (const file of new Set([staged.files.text, staged.files.picture, shown])) {
    if (file !== null) {
      await files.save(tx.wired, file, { copies: [view], isListed: false });
    }
  }

  return {
    viewID: view.id,
    tabID: page.tab,
    ...(write.leavesOut === 'words' ? {} : buildWords(write)),
    ...(write.leavesOut !== 'nothing' || page.status === null ? {} : { status: page.status }),
    ...tellNewDisk(tx, write.run),
    ...(page.blocked === null ? {} : { blocked: page.blocked }),
    ...(write.read.challenge === null ? {} : { challenge: write.read.challenge }),
    ...(write.read.leftOut === null ? {} : { leftOut: write.read.leftOut }),
    ...(write.read.isAtEnd === null ? {} : { isAtEnd: write.read.isAtEnd }),
    ...(write.showsPicture && shown !== null ? { picture: shown.staged } : {}),
    ...(write.read.saved === undefined
      ? {}
      : { savedTo: write.read.saved.path, bytes: write.read.saved.bytes }),
  };
}

function buildWords(write: PageWrite) {
  const staged = write.read.staged;
  const parts = collectTextParts(staged.text, PART_CHARACTERS);

  return {
    address: staged.page.address,
    title: staged.page.title,
    text: formatPageText(parts[0] ?? '', staged.page.controls, write.as),
    part: 1,
    parts: parts.length,
  };
}
